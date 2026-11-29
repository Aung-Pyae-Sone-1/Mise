CREATE TABLE uploads (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  uploaded_by  bigint NOT NULL REFERENCES users (id),
  filename     text NOT NULL,
  period_start date NOT NULL,
  period_end   date NOT NULL,
  status       text NOT NULL DEFAULT 'pending'
               CHECK (status IN ('pending', 'imported', 'failed')),
  created_at   timestamptz NOT NULL DEFAULT now(),
  CHECK (period_end >= period_start)
);

CREATE TABLE sales (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id  bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  menu_item_id bigint NOT NULL REFERENCES menu_items (id),
  upload_id    bigint NOT NULL REFERENCES uploads (id) ON DELETE CASCADE,
  sold_on      date NOT NULL,
  quantity     integer NOT NULL CHECK (quantity > 0)
);

CREATE TABLE sales_summaries (
  id           bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  upload_id    bigint NOT NULL UNIQUE REFERENCES uploads (id) ON DELETE CASCADE,
  stats_json   jsonb,
  summary_text text NOT NULL,
  source       text NOT NULL CHECK (source IN ('llm', 'template')),
  created_at   timestamptz NOT NULL DEFAULT now()
);
