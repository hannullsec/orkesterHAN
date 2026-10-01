-- Orkestra: oturumun hangi Codex slotuyla (CODEX_HOME) açıldığını kalıcı tutar.
-- Restore ve harness geçişleri aynı slotta kalsın diye spawn anındaki seçim
-- burada saklanır. Upstream sessions tablosuna dokunmamak için ayrı tablo.
--
-- Sürüm 9001: Orkestra migration'ları upstream numaralandırmasının dışında,
-- 9000+ aralığında durur; upstream'in gelecekteki bir 0167'si atlanmasın.
-- Bu tablo önce 0167 olarak yayımlandı. O sürümü uygulamış Orkestra DB'lerinde
-- tablo zaten var: IF NOT EXISTS ile korunur ve 167 kaydı silinir, böylece
-- upstream bir gün kendi 0167'sini eklerse goose (WithAllowMissing) onu uygular.
-- Kayıt yalnız tablo bu migration'dan ÖNCE varsa silinir; taze bir DB'de 167
-- upstream'e aittir ve dokunulmaz.

-- +goose Up
DELETE FROM goose_db_version
WHERE version_id = 167
  AND EXISTS (SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = 'orkestra_session_codex_slots');

CREATE TABLE IF NOT EXISTS orkestra_session_codex_slots (
    session_id TEXT PRIMARY KEY REFERENCES sessions(id) ON DELETE CASCADE,
    slot_id    TEXT NOT NULL,
    codex_home TEXT NOT NULL,
    created_at TEXT NOT NULL
);

-- +goose Down
DROP TABLE IF EXISTS orkestra_session_codex_slots;
