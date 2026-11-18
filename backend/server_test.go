package main

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
)

func newTestServer(t *testing.T) http.Handler {
	t.Helper()
	st, err := openStore(filepath.Join(t.TempDir(), "test.db"))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { st.Close() })
	return newServer(st)
}

func do(t *testing.T, h http.Handler, method, path, body string) *httptest.ResponseRecorder {
	t.Helper()
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, req)
	return rec
}

func TestCRUD(t *testing.T) {
	h := newTestServer(t)

	rec := do(t, h, "POST", "/api/students", `{"name":"小明"}`)
	if rec.Code != 201 {
		t.Fatalf("create: %d %s", rec.Code, rec.Body)
	}
	var created map[string]any
	json.Unmarshal(rec.Body.Bytes(), &created)
	id, _ := created["id"].(string)
	if id == "" {
		t.Fatal("missing id")
	}

	if rec := do(t, h, "PUT", "/api/students/"+id, `{"name":"小華"}`); rec.Code != 200 {
		t.Fatalf("update: %d", rec.Code)
	}
	rec = do(t, h, "GET", "/api/students", "")
	if !strings.Contains(rec.Body.String(), "小華") || strings.Contains(rec.Body.String(), "小明") {
		t.Fatalf("list after update: %s", rec.Body)
	}
	if rec := do(t, h, "DELETE", "/api/students/"+id, ""); rec.Code != 204 {
		t.Fatalf("delete: %d", rec.Code)
	}
	if rec := do(t, h, "DELETE", "/api/students/"+id, ""); rec.Code != 404 {
		t.Fatalf("delete again: %d", rec.Code)
	}
	if rec := do(t, h, "GET", "/api/nope", ""); rec.Code != 404 {
		t.Fatalf("unknown collection: %d", rec.Code)
	}
	if rec := do(t, h, "POST", "/api/students", `[1,2]`); rec.Code != 400 {
		t.Fatalf("non-object: %d", rec.Code)
	}
}

func TestImportExportClear(t *testing.T) {
	h := newTestServer(t)
	snap := `{"version":1,"settings":{"theme":"dark"},"data":{"students":[{"id":"a","name":"A"}],"lessons":[{"id":"l1","studentId":"a"}]}}`
	if rec := do(t, h, "POST", "/api/import", snap); rec.Code != 204 {
		t.Fatalf("import: %d %s", rec.Code, rec.Body)
	}
	rec := do(t, h, "GET", "/api/data", "")
	var got Snapshot
	json.Unmarshal(rec.Body.Bytes(), &got)
	if len(got.Data["students"]) != 1 || len(got.Data["lessons"]) != 1 || !strings.Contains(string(got.Settings), "dark") {
		t.Fatalf("export: %s", rec.Body)
	}
	if rec := do(t, h, "DELETE", "/api/data", ""); rec.Code != 204 {
		t.Fatalf("clear: %d", rec.Code)
	}
	rec = do(t, h, "GET", "/api/data", "")
	json.Unmarshal(rec.Body.Bytes(), &got)
	if len(got.Data["students"]) != 0 || string(got.Settings) != "null" {
		t.Fatalf("after clear: %s", rec.Body)
	}
}
