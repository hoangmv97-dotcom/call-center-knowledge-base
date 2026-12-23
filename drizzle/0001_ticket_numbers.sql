CREATE TABLE ticket_numbers (
  ticket_id INTEGER NOT NULL REFERENCES ticket_records(id) ON DELETE CASCADE,
  department TEXT NOT NULL,
  serial INTEGER NOT NULL CHECK(serial > 0),
  PRIMARY KEY (ticket_id, department),
  UNIQUE (department, serial)
);
