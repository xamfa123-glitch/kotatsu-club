// Kotatsu Club settings. These two values are safe to be public:
// the database is protected by the security rules in supabase/schema.sql.
// Supabase dashboard -> Project Settings -> API (or "Connect"):
//   supabaseUrl  = Project URL, like https://abcdefgh.supabase.co
//   supabaseKey  = the publishable key (sb_publishable_...) or, on older projects, the anon public key.
// NEVER put the secret / service_role key here.
window.KC_CONFIG = {
  supabaseUrl: 'https://kqoqjdicdlgmeuwoczyv.supabase.co',
  supabaseKey: 'sb_publishable_04JrCWJAxx2H8XMb_9QYHA_81Gb1ucl'
};
