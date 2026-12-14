CREATE TABLE practice_cards (
  household_id TEXT NOT NULL,
  profile_id TEXT NOT NULL,
  position TEXT NOT NULL,
  color INTEGER NOT NULL,
  played INTEGER NOT NULL,
  answer INTEGER NOT NULL,
  revision TEXT NOT NULL,
  stage INTEGER NOT NULL DEFAULT 0,
  due INTEGER NOT NULL,
  PRIMARY KEY (household_id, profile_id, position, color),
  FOREIGN KEY (household_id, profile_id) REFERENCES profiles(household_id, id)
);
