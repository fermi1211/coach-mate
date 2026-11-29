package main

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	_ "modernc.org/sqlite"
)

// 允許的集合。新增功能時在這裡加一個名字即可。
var collections = map[string]bool{
	"students":     true, // 學生
	"lessons":      true, // 課程與檢測（課表）
	"payments":     true, // 收費紀錄
	"leads":        true, // 潛在客群名單
	"measurements": true, // InBody 量測紀錄
	"workouts":     true, // 學生訓練菜單
	"events":       true, // 個人行程
}

var errNotFound = errors.New("not found")

type store struct{ db *sql.DB }

func openStore(path string) (*store, error) {
	db, err := sql.Open("sqlite", "file:"+path+"?_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)")
	if err != nil {
		return nil, err
	}
	db.SetMaxOpenConns(1) // SQLite 單一寫入者，避免 lock 問題
	_, err = db.Exec(`
CREATE TABLE IF NOT EXISTS records (
  collection TEXT NOT NULL,
  id         TEXT NOT NULL,
  data       TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (collection, id)
);
CREATE TABLE IF NOT EXISTS settings (
  id   INTEGER PRIMARY KEY CHECK (id = 1),
  data TEXT NOT NULL
);`)
	if err != nil {
		return nil, err
	}
	return &store{db: db}, nil
}

func (s *store) Close() error { return s.db.Close() }

func newID() string {
	b := make([]byte, 8)
	_, _ = rand.Read(b)
	return hex.EncodeToString(b)
}

func (s *store) list(col string) ([]json.RawMessage, error) {
	rows, err := s.db.Query(`SELECT data FROM records WHERE collection = ? ORDER BY rowid`, col)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []json.RawMessage{}
	for rows.Next() {
		var d string
		if err := rows.Scan(&d); err != nil {
			return nil, err
		}
		out = append(out, json.RawMessage(d))
	}
	return out, rows.Err()
}

// normalize 確保文件是 JSON 物件，並把 id 寫進文件裡。
func normalize(raw []byte, id string) (map[string]any, string, error) {
	var doc map[string]any
	if err := json.Unmarshal(raw, &doc); err != nil || doc == nil {
		return nil, "", fmt.Errorf("body 必須是 JSON 物件")
	}
	if id == "" {
		if v, ok := doc["id"].(string); ok && v != "" {
			id = v
		} else {
			id = newID()
		}
	}
	doc["id"] = id
	return doc, id, nil
}

func (s *store) upsert(tx execer, col string, doc map[string]any, id string) error {
	b, err := json.Marshal(doc)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`INSERT INTO records (collection, id, data, updated_at) VALUES (?, ?, ?, ?)
ON CONFLICT(collection, id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at`,
		col, id, string(b), time.Now().UTC().Format(time.RFC3339))
	return err
}

type execer interface {
	Exec(query string, args ...any) (sql.Result, error)
}

func (s *store) put(col, id string, raw []byte) (map[string]any, error) {
	doc, id, err := normalize(raw, id)
	if err != nil {
		return nil, err
	}
	return doc, s.upsert(s.db, col, doc, id)
}

func (s *store) delete(col, id string) error {
	res, err := s.db.Exec(`DELETE FROM records WHERE collection = ? AND id = ?`, col, id)
	if err != nil {
		return err
	}
	if n, _ := res.RowsAffected(); n == 0 {
		return errNotFound
	}
	return nil
}

func (s *store) getSettings() (json.RawMessage, error) {
	var d string
	err := s.db.QueryRow(`SELECT data FROM settings WHERE id = 1`).Scan(&d)
	if errors.Is(err, sql.ErrNoRows) {
		return json.RawMessage("null"), nil
	}
	return json.RawMessage(d), err
}

func putSettings(tx execer, raw json.RawMessage) error {
	var probe map[string]any
	if err := json.Unmarshal(raw, &probe); err != nil || probe == nil {
		return fmt.Errorf("settings 必須是 JSON 物件")
	}
	_, err := tx.Exec(`INSERT INTO settings (id, data) VALUES (1, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data`, string(raw))
	return err
}

func (s *store) putSettings(raw json.RawMessage) error { return putSettings(s.db, raw) }

// Snapshot 是匯出／匯入的備份格式。
type Snapshot struct {
	Version  int                          `json:"version"`
	Settings json.RawMessage              `json:"settings"`
	Data     map[string][]json.RawMessage `json:"data"`
}

func (s *store) snapshot() (*Snapshot, error) {
	snap := &Snapshot{Version: 1, Data: map[string][]json.RawMessage{}}
	var err error
	if snap.Settings, err = s.getSettings(); err != nil {
		return nil, err
	}
	for col := range collections {
		if snap.Data[col], err = s.list(col); err != nil {
			return nil, err
		}
	}
	return snap, nil
}

// replaceAll 以交易方式清空後寫入；snap 為 nil 代表只清空。
func (s *store) replaceAll(snap *Snapshot) error {
	tx, err := s.db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err := tx.Exec(`DELETE FROM records; DELETE FROM settings;`); err != nil {
		return err
	}
	if snap != nil {
		if len(snap.Settings) > 0 && string(snap.Settings) != "null" {
			if err := putSettings(tx, snap.Settings); err != nil {
				return err
			}
		}
		for col, docs := range snap.Data {
			if !collections[col] {
				continue
			}
			for _, raw := range docs {
				doc, id, err := normalize(raw, "")
				if err != nil {
					return fmt.Errorf("%s: %w", col, err)
				}
				if err := s.upsert(tx, col, doc, id); err != nil {
					return err
				}
			}
		}
	}
	return tx.Commit()
}
