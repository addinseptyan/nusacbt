-- Registri tag mata pelajaran: tag tetap tersedia walau sudah tidak dipakai mata pelajaran mana pun,
-- sehingga tag tanpa pemakaian bisa dihapus dari daftar tag.
CREATE TABLE topic_tags (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT topic_tags_name_check CHECK (
    char_length(btrim(name)) BETWEEN 1 AND 30
    AND name !~ '[[:cntrl:]]'
  )
);

CREATE UNIQUE INDEX topic_tags_name_ci_idx ON topic_tags (lower(name));

-- Isi awal dari tag yang sudah ada; nama memakai tulisan pertama menurut urutan huruf.
INSERT INTO topic_tags (name)
SELECT DISTINCT ON (lower(tag)) tag
FROM (SELECT unnest(tags) AS tag FROM question_topics) AS used
WHERE tag IS NOT NULL AND btrim(tag) <> ''
ORDER BY lower(tag), tag;
