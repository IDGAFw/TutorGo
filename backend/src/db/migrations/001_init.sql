-- TutorGo.kz initial schema (see docs/07-architecture.md, docs/diagrams/er-diagram.md)
-- All timestamps are timestamptz (stored in UTC). Money is integer tenge (KZT).

CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TYPE user_role AS ENUM ('student', 'tutor', 'admin');
CREATE TYPE document_status AS ENUM ('pending', 'approved', 'rejected');
CREATE TYPE booking_status AS ENUM ('pending', 'confirmed', 'cancelled', 'completed');
CREATE TYPE lesson_format AS ENUM ('online', 'offline');
CREATE TYPE payment_status AS ENUM ('pending', 'success', 'failed', 'refund_pending');
CREATE TYPE payout_status AS ENUM ('pending', 'processing', 'completed');

CREATE TABLE users (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL,
  password_hash text NOT NULL,
  role          user_role NOT NULL,
  full_name     text NOT NULL CHECK (char_length(full_name) BETWEEN 2 AND 120),
  is_active     boolean NOT NULL DEFAULT true,
  created_at    timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX users_email_lower_uq ON users (lower(email));

-- Revocable refresh sessions (FR-02, T-02). Only a SHA-256 hash of the token is stored.
CREATE TABLE refresh_sessions (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  text NOT NULL UNIQUE,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX refresh_sessions_user_idx ON refresh_sessions (user_id);

CREATE TABLE tutor_profiles (
  user_id          uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  bio              text NOT NULL CHECK (char_length(bio) BETWEEN 10 AND 3000),
  education        text NOT NULL CHECK (char_length(education) BETWEEN 2 AND 500),
  experience_years smallint NOT NULL CHECK (experience_years BETWEEN 0 AND 60),
  hourly_rate      integer NOT NULL CHECK (hourly_rate > 0),
  currency         char(3) NOT NULL DEFAULT 'KZT',
  city             text,
  timezone         text NOT NULL DEFAULT 'Asia/Almaty',
  formats          lesson_format[] NOT NULL DEFAULT '{online}',
  meeting_url      text,
  is_verified      boolean NOT NULL DEFAULT false,
  rating_avg       numeric(3,2) NOT NULL DEFAULT 0,
  rating_count     integer NOT NULL DEFAULT 0,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE subjects (
  id      serial PRIMARY KEY,
  slug    text NOT NULL UNIQUE,
  name_ru text NOT NULL
);

CREATE TABLE tutor_subjects (
  tutor_id   uuid NOT NULL REFERENCES tutor_profiles(user_id) ON DELETE CASCADE,
  subject_id integer NOT NULL REFERENCES subjects(id),
  level      text NOT NULL CHECK (char_length(level) BETWEEN 1 AND 60),
  price      integer NOT NULL CHECK (price > 0),
  PRIMARY KEY (tutor_id, subject_id, level)
);
CREATE INDEX tutor_subjects_subject_idx ON tutor_subjects (subject_id);

CREATE TABLE tutor_documents (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id        uuid NOT NULL REFERENCES tutor_profiles(user_id) ON DELETE CASCADE,
  object_key      text NOT NULL,
  original_name   text NOT NULL,
  mime_type       text NOT NULL,
  size_bytes      integer NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 10485760),
  status          document_status NOT NULL DEFAULT 'pending',
  decision_reason text,
  reviewed_by     uuid REFERENCES users(id),
  reviewed_at     timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CHECK (status <> 'rejected' OR decision_reason IS NOT NULL)
);
CREATE INDEX tutor_documents_tutor_idx ON tutor_documents (tutor_id);

-- Weekly availability in the tutor's own time zone. weekday: ISO 1=Mon .. 7=Sun.
CREATE TABLE tutor_availability (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id   uuid NOT NULL REFERENCES tutor_profiles(user_id) ON DELETE CASCADE,
  weekday    smallint NOT NULL CHECK (weekday BETWEEN 1 AND 7),
  start_time time NOT NULL,
  end_time   time NOT NULL,
  CHECK (end_time > start_time)
);
CREATE INDEX tutor_availability_tutor_idx ON tutor_availability (tutor_id, weekday);

CREATE TABLE tutor_time_off (
  id        uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id  uuid NOT NULL REFERENCES tutor_profiles(user_id) ON DELETE CASCADE,
  starts_at timestamptz NOT NULL,
  ends_at   timestamptz NOT NULL,
  reason    text,
  CHECK (ends_at > starts_at)
);
CREATE INDEX tutor_time_off_tutor_idx ON tutor_time_off (tutor_id, starts_at);

CREATE TABLE bookings (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id        uuid NOT NULL REFERENCES users(id),
  tutor_id          uuid NOT NULL REFERENCES tutor_profiles(user_id),
  subject_id        integer NOT NULL REFERENCES subjects(id),
  starts_at         timestamptz NOT NULL,
  ends_at           timestamptz NOT NULL,
  duration_minutes  smallint NOT NULL CHECK (duration_minutes BETWEEN 30 AND 180),
  format            lesson_format NOT NULL,
  price_amount      integer NOT NULL CHECK (price_amount > 0),
  currency          char(3) NOT NULL DEFAULT 'KZT',
  status            booking_status NOT NULL DEFAULT 'pending',
  tutor_accepted_at timestamptz,
  expires_at        timestamptz,
  client_request_key text NOT NULL,
  cancel_reason     text,
  cancelled_by      uuid REFERENCES users(id),
  meeting_url       text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  CHECK (ends_at > starts_at),
  CHECK (student_id <> tutor_id),
  CHECK (status <> 'cancelled' OR cancel_reason IS NOT NULL),
  UNIQUE (student_id, client_request_key),
  -- NFR-07: no overlapping active bookings for one tutor; half-open range permits adjacent lessons.
  CONSTRAINT bookings_no_overlap EXCLUDE USING gist (
    tutor_id WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (status IN ('pending', 'confirmed'))
);
CREATE INDEX bookings_student_idx ON bookings (student_id, starts_at DESC);
CREATE INDEX bookings_tutor_idx ON bookings (tutor_id, starts_at DESC);
CREATE INDEX bookings_pending_expiry_idx ON bookings (expires_at) WHERE status = 'pending';

CREATE TABLE payments (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id     uuid NOT NULL REFERENCES bookings(id),
  amount         integer NOT NULL CHECK (amount > 0),
  currency       char(3) NOT NULL,
  status         payment_status NOT NULL DEFAULT 'pending',
  provider       text NOT NULL DEFAULT 'sandbox',
  provider_tx_id text UNIQUE,
  created_at     timestamptz NOT NULL DEFAULT now(),
  paid_at        timestamptz
);
-- At most one successful payment per booking (NFR-07: no double payment).
CREATE UNIQUE INDEX payments_one_success_per_booking ON payments (booking_id) WHERE status = 'success';
CREATE INDEX payments_booking_idx ON payments (booking_id);

-- Receipt of every provider callback; provider_event_id uniqueness deduplicates repeated events.
CREATE TABLE payment_events (
  provider_event_id text PRIMARY KEY,
  payment_id        uuid REFERENCES payments(id),
  event_type        text NOT NULL,
  outcome           text NOT NULL,
  payload           jsonb NOT NULL,
  received_at       timestamptz NOT NULL DEFAULT now()
);

-- Late / conflicting payments that need manual refund or reconciliation.
CREATE TABLE reconciliation_items (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_id  uuid REFERENCES payments(id),
  booking_id  uuid REFERENCES bookings(id),
  reason      text NOT NULL,
  resolved    boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE payouts (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tutor_id   uuid NOT NULL REFERENCES tutor_profiles(user_id),
  booking_id uuid NOT NULL UNIQUE REFERENCES bookings(id),
  amount     integer NOT NULL CHECK (amount > 0),
  currency   char(3) NOT NULL,
  status     payout_status NOT NULL DEFAULT 'pending',
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE reviews (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL UNIQUE REFERENCES bookings(id),
  student_id uuid NOT NULL REFERENCES users(id),
  tutor_id   uuid NOT NULL REFERENCES tutor_profiles(user_id),
  rating     smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  comment    text NOT NULL CHECK (char_length(comment) BETWEEN 1 AND 2000),
  is_hidden  boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reviews_tutor_idx ON reviews (tutor_id, created_at DESC);

CREATE TABLE favorites (
  student_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  tutor_id   uuid NOT NULL REFERENCES tutor_profiles(user_id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (student_id, tutor_id)
);

CREATE TABLE notifications (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id    uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type       text NOT NULL,
  payload    jsonb NOT NULL DEFAULT '{}',
  dedup_key  text NOT NULL,
  is_read    boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, dedup_key)
);
CREATE INDEX notifications_user_idx ON notifications (user_id, created_at DESC);

CREATE TABLE messages (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  sender_id  uuid NOT NULL REFERENCES users(id),
  body       text NOT NULL CHECK (char_length(body) BETWEEN 1 AND 2000),
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX messages_booking_idx ON messages (booking_id, created_at);

CREATE TABLE audit_log (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id    uuid REFERENCES users(id),
  action      text NOT NULL,
  target_type text NOT NULL,
  target_id   text NOT NULL,
  details     jsonb NOT NULL DEFAULT '{}',
  created_at  timestamptz NOT NULL DEFAULT now()
);

INSERT INTO subjects (slug, name_ru) VALUES
  ('math', 'Математика'),
  ('physics', 'Физика'),
  ('chemistry', 'Химия'),
  ('biology', 'Биология'),
  ('english', 'Английский язык'),
  ('kazakh', 'Казахский язык'),
  ('russian', 'Русский язык'),
  ('informatics', 'Информатика'),
  ('history-kz', 'История Казахстана');
