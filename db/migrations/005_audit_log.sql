CREATE TABLE audit_log (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  business_id bigint NOT NULL REFERENCES businesses (id) ON DELETE CASCADE,
  user_id     bigint REFERENCES users (id),
  entity      text NOT NULL,
  entity_id   bigint NOT NULL,
  field       text NOT NULL,
  old_value   text,
  new_value   text,
  at          timestamptz NOT NULL DEFAULT now()
);
