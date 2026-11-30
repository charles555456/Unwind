-- ═══════════════════════════════════════════════════════════
--  Unwind v5 — Cards: swipeable note cards made from Heptabase
-- ═══════════════════════════════════════════════════════════
--
--  One row is one card set: a note (a video, a post, an article)
--  distilled into a few slides that swipe sideways, like a carousel.
--  The heptabase-ig-cards skill writes them; the private Cards page
--  reads them after unlocking. Nobody can read the table directly
--  (RLS on, no policies). Access goes through these functions only:
--
--    get_cards(pw)                              the Cards page
--    add_card(pw, title, source, url, area, slides)
--    update_card(pw, id, read, archived)
--    delete_card(pw, id)
--
--  slides is a JSON array: [{ "kind": "cover"|"point"|"action"|"source",
--                             "heading": "…", "body": "…" }]
-- ═══════════════════════════════════════════════════════════

CREATE TABLE IF NOT EXISTS cards (
  id          BIGSERIAL PRIMARY KEY,
  title       TEXT NOT NULL,
  source      TEXT NOT NULL DEFAULT '',     -- e.g. the video or post title
  source_url  TEXT NOT NULL DEFAULT '',
  area        TEXT NOT NULL DEFAULT '',     -- Thought Bank area: 健康、情緒、心智、關係、事業、金錢、環境
  slides      JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  read_at     TIMESTAMPTZ,
  archived    BOOLEAN NOT NULL DEFAULT false
);
CREATE INDEX IF NOT EXISTS cards_created ON cards (created_at DESC);

ALTER TABLE cards ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION get_cards(pw TEXT)
RETURNS SETOF cards
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT verify_pw(pw) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  RETURN QUERY SELECT * FROM cards ORDER BY created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION add_card(
  pw TEXT, p_title TEXT, p_source TEXT, p_source_url TEXT, p_area TEXT, p_slides JSONB
)
RETURNS cards
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
DECLARE result cards;
BEGIN
  IF NOT verify_pw(pw) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  IF jsonb_typeof(p_slides) <> 'array' THEN RAISE EXCEPTION 'slides must be an array'; END IF;
  INSERT INTO cards (title, source, source_url, area, slides)
  VALUES (p_title, COALESCE(p_source, ''), COALESCE(p_source_url, ''), COALESCE(p_area, ''), p_slides)
  RETURNING * INTO result;
  RETURN result;
END;
$$;

CREATE OR REPLACE FUNCTION update_card(pw TEXT, p_id BIGINT, p_read BOOLEAN, p_archived BOOLEAN)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT verify_pw(pw) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  UPDATE cards SET
    read_at  = CASE WHEN p_read IS NULL THEN read_at WHEN p_read THEN COALESCE(read_at, now()) ELSE NULL END,
    archived = COALESCE(p_archived, archived)
  WHERE id = p_id;
END;
$$;

CREATE OR REPLACE FUNCTION delete_card(pw TEXT, p_id BIGINT)
RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT verify_pw(pw) THEN RAISE EXCEPTION 'unauthorized'; END IF;
  DELETE FROM cards WHERE id = p_id;
END;
$$;
