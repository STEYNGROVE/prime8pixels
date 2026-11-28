CREATE TABLE IF NOT EXISTS conversion_totals (
  day INTEGER NOT NULL,
  event TEXT NOT NULL CHECK (event IN ('brief', 'proposal', 'quote', 'enquiry')),
  count INTEGER NOT NULL CHECK (count > 0),
  PRIMARY KEY (day, event)
);
