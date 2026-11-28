-- Keep the original signed text addressable by version. Publish replacement
-- text under a new version; its digest is derived from the stored UTF-8 bytes.
CREATE FUNCTION aitab_lite.prepare_creator_agreement() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD.version, OLD.content) IS DISTINCT FROM (NEW.version, NEW.content) THEN
    RAISE EXCEPTION 'Agreement versions are immutable; insert a new version';
  END IF;
  NEW.sha256 := encode(sha256(convert_to(NEW.content, 'UTF8')), 'hex');
  RETURN NEW;
END;
$$;
CREATE TRIGGER creator_agreement_content BEFORE INSERT OR UPDATE ON aitab_lite.creator_agreement_version
  FOR EACH ROW EXECUTE FUNCTION aitab_lite.prepare_creator_agreement();

INSERT INTO aitab_lite.creator_agreement_version(version, content, active)
SELECT 'draft-0', '创作者协议尚未定稿，暂不开放签署。', NOT EXISTS (
  SELECT 1 FROM aitab_lite.creator_agreement_version WHERE active
);
