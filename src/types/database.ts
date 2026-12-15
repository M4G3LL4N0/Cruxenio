export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[];

export type Database = {
  public: {
    Tables: Record<string, never>;
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
  cruxenio: {
    Tables: {
      move_votes: {
        Row: {
          id: string;
          move_id: string;
          session_id: string | null;
          value: number;
          ip_hash: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          move_id: string;
          session_id?: string | null;
          value: number;
          ip_hash?: string | null;
          created_at?: string;
        };
        Update: {
          id?: string;
          move_id?: string;
          session_id?: string | null;
          value?: number;
          ip_hash?: string | null;
          created_at?: string;
        };
        Relationships: [];
      };
      waitlist_signups: {
        Row: {
          id: string;
          email: string;
          name: string | null;
          source: string;
          metadata: Json;
          created_at: string;
        };
        Insert: {
          id?: string;
          email: string;
          name?: string | null;
          source?: string;
          metadata?: Json;
          created_at?: string;
        };
        Update: {
          id?: string;
          email?: string;
          name?: string | null;
          source?: string;
          metadata?: Json;
          created_at?: string;
        };
        Relationships: [];
      };
      moves: {
        Row: {
          id: string;
          slug: string;
          title: string;
          summary: string;
          situation: string;
          action_steps: string[];
          why_it_works: string | null;
          when_not_to_use: string | null;
          tags: string[];
          is_featured: boolean;
          status: 'draft' | 'published';
          created_at: string;
        };
        Insert: {
          id?: string;
          slug: string;
          title: string;
          summary: string;
          situation: string;
          action_steps?: string[];
          why_it_works?: string | null;
          when_not_to_use?: string | null;
          tags?: string[];
          is_featured?: boolean;
          status?: 'draft' | 'published';
          created_at?: string;
        };
        Update: {
          id?: string;
          slug?: string;
          title?: string;
          summary?: string;
          situation?: string;
          action_steps?: string[];
          why_it_works?: string | null;
          when_not_to_use?: string | null;
          tags?: string[];
          is_featured?: boolean;
          status?: 'draft' | 'published';
          created_at?: string;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
