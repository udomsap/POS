CREATE TABLE catalog_revision (id INTEGER PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 0);
INSERT INTO catalog_revision VALUES (1,0);
CREATE TRIGGER catalog_insert AFTER INSERT ON products BEGIN UPDATE catalog_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER catalog_update AFTER UPDATE ON products BEGIN UPDATE catalog_revision SET revision=revision+1 WHERE id=1; END;
CREATE TRIGGER catalog_delete AFTER DELETE ON products BEGIN UPDATE catalog_revision SET revision=revision+1 WHERE id=1; END;
CREATE INDEX IF NOT EXISTS moves_created ON moves(created);
CREATE INDEX IF NOT EXISTS audit_created ON audit(created);
