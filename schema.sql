PRAGMA journal_mode=WAL;
PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS users(id INTEGER PRIMARY KEY,email TEXT UNIQUE NOT NULL,name TEXT NOT NULL,hash TEXT NOT NULL,role TEXT CHECK(role IN ('fan','admin')) NOT NULL);
CREATE TABLE IF NOT EXISTS balls(seq INTEGER PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS predictions(user INTEGER REFERENCES users, game INTEGER, innings INTEGER, over INTEGER,bucket TEXT CHECK(bucket IN ('0-5','6-10','11+')),points INTEGER,PRIMARY KEY(user,game,innings,over));
CREATE TABLE IF NOT EXISTS messages(id INTEGER PRIMARY KEY,user INTEGER REFERENCES users,text TEXT,created INTEGER);
CREATE INDEX IF NOT EXISTS predictions_by_over ON predictions(game,innings,over);
