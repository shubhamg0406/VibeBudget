import { Capacitor } from "@capacitor/core";
import { createClient, SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./supabaseTypes";

// Undefined when the module is loaded by Node instead of Vite.
const viteEnv = import.meta.env as ImportMetaEnv | undefined;
const supabaseUrl = viteEnv ? viteEnv.VITE_SUPABASE_URL : process.env.VITE_SUPABASE_URL;
const supabaseAnonKey = viteEnv ? viteEnv.VITE_SUPABASE_ANON_KEY : process.env.VITE_SUPABASE_ANON_KEY;

let client: SupabaseClient<Database> | null = null;

if (supabaseUrl && supabaseAnonKey) {
  client = createClient<Database>(supabaseUrl, supabaseAnonKey, {
    // PKCE keeps tokens out of the app link that brings the Android app back after sign-in.
    auth: { flowType: Capacitor.isNativePlatform() ? "pkce" : "implicit" },
  });
} else {
  console.warn(
    "[supabase] VITE_SUPABASE_URL or VITE_SUPABASE_ANON_KEY is not set. Sign-in will not work until they are."
  );
}

export function getSupabaseClient(): SupabaseClient<Database> | null {
  return client;
}

// The @supabase/postgrest-js GenericSchema constraint check (conditional type
// in SupabaseClient) sometimes fails with complex Database types. Using the
// unparameterized SupabaseClient gives any-typed queries which is equivalent
// to runtime behavior (the actual PostgREST API is schema-validated server-side).
export const supabase = client as unknown as SupabaseClient;
