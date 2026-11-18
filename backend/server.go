package main

import (
	"encoding/json"
	"errors"
	"io"
	"log"
	"net/http"
)

const maxBody = 20 << 20 // 20MB，足夠容納匯入的備份檔

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}

func writeErr(w http.ResponseWriter, status int, msg string) {
	writeJSON(w, status, map[string]string{"error": msg})
}

func serverErr(w http.ResponseWriter, err error) {
	log.Printf("error: %v", err)
	writeErr(w, http.StatusInternalServerError, "伺服器錯誤")
}

func readBody(w http.ResponseWriter, r *http.Request) ([]byte, bool) {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, maxBody))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "讀取 body 失敗")
		return nil, false
	}
	return b, true
}

func newServer(st *store) http.Handler {
	mux := http.NewServeMux()

	mux.HandleFunc("GET /api/health", func(w http.ResponseWriter, r *http.Request) {
		writeJSON(w, http.StatusOK, map[string]string{"status": "ok"})
	})

	mux.HandleFunc("GET /api/data", func(w http.ResponseWriter, r *http.Request) {
		snap, err := st.snapshot()
		if err != nil {
			serverErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, snap)
	})

	mux.HandleFunc("DELETE /api/data", func(w http.ResponseWriter, r *http.Request) {
		if err := st.replaceAll(nil); err != nil {
			serverErr(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("POST /api/import", func(w http.ResponseWriter, r *http.Request) {
		b, ok := readBody(w, r)
		if !ok {
			return
		}
		var snap Snapshot
		if err := json.Unmarshal(b, &snap); err != nil || snap.Data == nil {
			writeErr(w, http.StatusBadRequest, "備份檔格式不對")
			return
		}
		if err := st.replaceAll(&snap); err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	mux.HandleFunc("GET /api/settings", func(w http.ResponseWriter, r *http.Request) {
		s, err := st.getSettings()
		if err != nil {
			serverErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, s)
	})

	mux.HandleFunc("PUT /api/settings", func(w http.ResponseWriter, r *http.Request) {
		b, ok := readBody(w, r)
		if !ok {
			return
		}
		if err := st.putSettings(b); err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, json.RawMessage(b))
	})

	// 通用集合 CRUD
	col := func(w http.ResponseWriter, r *http.Request) (string, bool) {
		c := r.PathValue("col")
		if !collections[c] {
			writeErr(w, http.StatusNotFound, "沒有這個集合")
			return "", false
		}
		return c, true
	}

	mux.HandleFunc("GET /api/{col}", func(w http.ResponseWriter, r *http.Request) {
		c, ok := col(w, r)
		if !ok {
			return
		}
		docs, err := st.list(c)
		if err != nil {
			serverErr(w, err)
			return
		}
		writeJSON(w, http.StatusOK, docs)
	})

	mux.HandleFunc("POST /api/{col}", func(w http.ResponseWriter, r *http.Request) {
		c, ok := col(w, r)
		if !ok {
			return
		}
		b, ok := readBody(w, r)
		if !ok {
			return
		}
		doc, err := st.put(c, "", b)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
		writeJSON(w, http.StatusCreated, doc)
	})

	mux.HandleFunc("PUT /api/{col}/{id}", func(w http.ResponseWriter, r *http.Request) {
		c, ok := col(w, r)
		if !ok {
			return
		}
		b, ok := readBody(w, r)
		if !ok {
			return
		}
		doc, err := st.put(c, r.PathValue("id"), b)
		if err != nil {
			writeErr(w, http.StatusBadRequest, err.Error())
			return
		}
		writeJSON(w, http.StatusOK, doc)
	})

	mux.HandleFunc("DELETE /api/{col}/{id}", func(w http.ResponseWriter, r *http.Request) {
		c, ok := col(w, r)
		if !ok {
			return
		}
		err := st.delete(c, r.PathValue("id"))
		if errors.Is(err, errNotFound) {
			writeErr(w, http.StatusNotFound, "找不到這筆資料")
			return
		}
		if err != nil {
			serverErr(w, err)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})

	return mux
}
