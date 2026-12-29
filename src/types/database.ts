export type StudentStatus = "active" | "paused" | "archived";

export type LessonStatus =
  | "scheduled"
  | "completed"
  | "cancelled_in_time"
  | "cancelled_late";

export type PaymentMethod = "bit" | "paybox" | "cash" | "bank_transfer";

export type CancelReason =
  | "holiday"
  | "sick"
  | "no_reason"
  | "cancelled_in_advance"
  | "rescheduled";

export type Student = {
  id: string;
  created_at: string;
  teacher_id: string;
  student_name: string;
  mother_name: string;
  student_phone: string | null;
  mother_phone: string;
  parent_email: string | null;
  address: string;
  entrance: string | null;
  entry_code: string | null;
  floor: string | null;
  apartment_number: string | null;
  grade: string;
  academic_level: string;
  school: string;
  hourly_rate: number;
  default_lesson_duration_minutes: number;
  sort_order: number;
  preferred_learning_day: string[];
  preferred_learning_time: string | null;
  is_biweekly: boolean;
  biweekly_anchor_date: string | null;
  status: StudentStatus;
  notes: string | null;
  upcoming_exam_date: string | null;
  google_recurring_event_id: string | null;
};

export type Lesson = {
  id: string;
  created_at: string;
  teacher_id: string;
  student_id: string;
  date_time: string;
  duration_minutes: number;
  price: number;
  status: LessonStatus;
  is_paid: boolean;
  payment_method: PaymentMethod | null;
  payment_date: string | null;
  lesson_summary: string | null;
  google_event_id: string | null;
  cancel_reason: CancelReason | null;
  cancel_fee: number | null;
  receipt_id: string | null;
};

export type Receipt = {
  id: string;
  status: "pending" | "issued" | "cancelled";
  document_number: number | null;
  document_url: string | null;
};

export type GoogleCalendarConnection = {
  teacher_id: string;
  access_token: string;
  refresh_token: string;
  token_expires_at: string;
  google_email: string | null;
  created_at: string;
};

export type LessonWithStudent = Lesson & {
  student: Pick<
    Student,
    | "id"
    | "student_name"
    | "mother_phone"
    | "student_phone"
    | "hourly_rate"
    | "address"
    | "entrance"
    | "entry_code"
    | "floor"
    | "apartment_number"
  >;
};

export type ExamScore = {
  id: string;
  created_at: string;
  teacher_id: string;
  student_id: string;
  exam_date: string;
  subject: string;
  score: number;
  notes: string | null;
};

// Note: every type here (Student, Lesson, Database, and each table's
// Row/Insert/Update) must be a `type` alias, not an `interface`. Supabase's
// client resolves table types through several layers of nested generic
// defaults, and an `interface` reference in that chain makes the resolution
// bottom out at `never` instead of the real shape - `type` aliases resolve
// correctly. Matches the style `supabase gen types` itself emits.
export type Database = {
  public: {
    Tables: {
      students: {
        Row: Student;
        Insert: {
          teacher_id?: string;
          student_name: string;
          mother_name: string;
          student_phone?: string | null;
          mother_phone: string;
          parent_email?: string | null;
          address: string;
          entrance?: string | null;
          entry_code?: string | null;
          floor?: string | null;
          apartment_number?: string | null;
          grade: string;
          academic_level: string;
          school: string;
          hourly_rate: number;
          default_lesson_duration_minutes?: number;
          sort_order?: number;
          preferred_learning_day: string[];
          preferred_learning_time?: string | null;
          is_biweekly?: boolean;
          biweekly_anchor_date?: string | null;
          status?: StudentStatus;
          notes?: string | null;
          upcoming_exam_date?: string | null;
          google_recurring_event_id?: string | null;
        };
        Update: {
          teacher_id?: string;
          student_name?: string;
          mother_name?: string;
          student_phone?: string | null;
          mother_phone?: string;
          parent_email?: string | null;
          address?: string;
          entrance?: string | null;
          entry_code?: string | null;
          floor?: string | null;
          apartment_number?: string | null;
          grade?: string;
          academic_level?: string;
          school?: string;
          hourly_rate?: number;
          default_lesson_duration_minutes?: number;
          sort_order?: number;
          preferred_learning_day?: string[];
          preferred_learning_time?: string | null;
          is_biweekly?: boolean;
          biweekly_anchor_date?: string | null;
          status?: StudentStatus;
          notes?: string | null;
          upcoming_exam_date?: string | null;
          google_recurring_event_id?: string | null;
        };
        Relationships: [];
      };
      lessons: {
        Row: Lesson;
        Insert: {
          teacher_id?: string;
          student_id: string;
          date_time: string;
          duration_minutes?: number;
          price: number;
          status?: LessonStatus;
          is_paid?: boolean;
          payment_method?: PaymentMethod | null;
          payment_date?: string | null;
          lesson_summary?: string | null;
          google_event_id?: string | null;
          cancel_reason?: CancelReason | null;
          cancel_fee?: number | null;
          receipt_id?: string | null;
        };
        Update: {
          teacher_id?: string;
          student_id?: string;
          date_time?: string;
          duration_minutes?: number;
          price?: number;
          status?: LessonStatus;
          is_paid?: boolean;
          payment_method?: PaymentMethod | null;
          payment_date?: string | null;
          lesson_summary?: string | null;
          google_event_id?: string | null;
          cancel_reason?: CancelReason | null;
          cancel_fee?: number | null;
          receipt_id?: string | null;
        };
        Relationships: [];
      };
      google_calendar_connections: {
        Row: GoogleCalendarConnection;
        Insert: {
          teacher_id?: string;
          access_token: string;
          refresh_token: string;
          token_expires_at: string;
          google_email?: string | null;
        };
        Update: {
          access_token?: string;
          refresh_token?: string;
          token_expires_at?: string;
          google_email?: string | null;
        };
        Relationships: [];
      };
      receipts: {
        Row: Receipt & {
          created_at: string;
          teacher_id: string;
          amount: number | null;
          document_id: number | null;
        };
        Insert: { teacher_id?: string };
        Update: {
          status?: Receipt["status"];
          amount?: number | null;
          document_id?: number | null;
          document_number?: number | null;
          document_url?: string | null;
        };
        Relationships: [];
      };
      sumit_connections: {
        Row: { teacher_id: string; company_id: number; api_key: string; created_at: string };
        Insert: { teacher_id: string; company_id: number; api_key: string };
        Update: { company_id?: number; api_key?: string };
        Relationships: [];
      };
      exam_scores: {
        Row: ExamScore;
        Insert: {
          teacher_id?: string;
          student_id: string;
          exam_date: string;
          subject: string;
          score: number;
          notes?: string | null;
        };
        Update: {
          teacher_id?: string;
          student_id?: string;
          exam_date?: string;
          subject?: string;
          score?: number;
          notes?: string | null;
        };
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
  };
};
