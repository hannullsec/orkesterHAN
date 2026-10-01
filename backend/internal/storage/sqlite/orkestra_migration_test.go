package sqlite

import "testing"

// Orkestra DBs that applied the codex-slot table as version 167 keep the table
// and its rows under 9001, and 167 is freed so a future upstream 0167 runs.
func TestOrkestraCodexSlotMigrationAdoptsLegacyVersion167(t *testing.T) {
	db := openMigratedDatabaseCopy(t, 166)
	for _, stmt := range []string{
		`CREATE TABLE orkestra_session_codex_slots (session_id TEXT PRIMARY KEY, slot_id TEXT NOT NULL, codex_home TEXT NOT NULL, created_at TEXT NOT NULL)`,
		`INSERT INTO orkestra_session_codex_slots VALUES ('s1', '2', 'C:/u/.codex-2', '2026-09-30T00:00:00Z')`,
		`INSERT INTO goose_db_version (version_id, is_applied) VALUES (167, 1)`,
	} {
		if _, err := db.Exec(stmt); err != nil {
			t.Fatalf("seed legacy 0167: %v", err)
		}
	}
	if err := migrate(db); err != nil {
		t.Fatalf("migrate legacy Orkestra DB: %v", err)
	}
	var n int
	if err := db.QueryRow(`SELECT COUNT(*) FROM goose_db_version WHERE version_id = 167`).Scan(&n); err != nil || n != 0 {
		t.Fatalf("legacy 167 record count = %d, %v; want freed", n, err)
	}
	if err := db.QueryRow(`SELECT COUNT(*) FROM goose_db_version WHERE version_id = 9001 AND is_applied = 1`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("9001 applied = %d, %v", n, err)
	}
	var slot string
	if err := db.QueryRow(`SELECT slot_id FROM orkestra_session_codex_slots WHERE session_id = 's1'`).Scan(&slot); err != nil || slot != "2" {
		t.Fatalf("legacy row = %q, %v", slot, err)
	}
	// A second start is a no-op.
	if err := migrate(db); err != nil {
		t.Fatalf("re-migrate: %v", err)
	}
}

func TestOrkestraCodexSlotMigrationFreshDatabase(t *testing.T) {
	db := openMigratedDatabaseCopy(t, 166)
	if err := migrate(db); err != nil {
		t.Fatal(err)
	}
	var n int
	if err := db.QueryRow(`SELECT COUNT(*) FROM sqlite_master WHERE type = 'table' AND name = 'orkestra_session_codex_slots'`).Scan(&n); err != nil || n != 1 {
		t.Fatalf("table count = %d, %v", n, err)
	}
}
