/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_SUPABASE_URL?: string;
  readonly VITE_SUPABASE_ANON_KEY?: string;
  /** Where the API lives when it is not on the same origin as the app. */
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_GOOGLE_PICKER_API_KEY?: string;
  readonly VITE_TEST_USER_EMAIL?: string;
}
