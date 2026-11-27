PRAGMA foreign_keys=ON;
CREATE TABLE request_guards(valid INTEGER NOT NULL CHECK(valid=1));
