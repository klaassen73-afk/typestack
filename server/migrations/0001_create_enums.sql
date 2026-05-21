-- Up Migration
CREATE TYPE font_source AS ENUM ('local', 'adobe', 'google');
CREATE TYPE font_category AS ENUM ('serif', 'sans-serif', 'monospace', 'display', 'handwriting');
CREATE TYPE user_role AS ENUM ('admin', 'user');
CREATE TYPE activation_action AS ENUM ('activate', 'deactivate');
CREATE TYPE activation_trigger AS ENUM ('manual', 'auto', 'collection');
CREATE TYPE output_profile AS ENUM ('print', 'web', 'video', 'presentation');

-- Down Migration
DROP TYPE IF EXISTS output_profile;
DROP TYPE IF EXISTS activation_trigger;
DROP TYPE IF EXISTS activation_action;
DROP TYPE IF EXISTS user_role;
DROP TYPE IF EXISTS font_category;
DROP TYPE IF EXISTS font_source;
