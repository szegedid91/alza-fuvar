export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.5"
  }
  public: {
    Tables: {
      adjustments: {
        Row: {
          amount: number
          covered_dates: string[] | null
          created_at: string
          created_by: string | null
          evidence_id: string | null
          id: string
          paid_on: string | null
          reason: string | null
          type: Database["public"]["Enums"]["adjustment_type"]
          user_id: string
          work_date: string
          workspace_id: string
        }
        Insert: {
          amount: number
          covered_dates?: string[] | null
          created_at?: string
          created_by?: string | null
          evidence_id?: string | null
          id?: string
          paid_on?: string | null
          reason?: string | null
          type: Database["public"]["Enums"]["adjustment_type"]
          user_id: string
          work_date: string
          workspace_id: string
        }
        Update: {
          amount?: number
          covered_dates?: string[] | null
          created_at?: string
          created_by?: string | null
          evidence_id?: string | null
          id?: string
          paid_on?: string | null
          reason?: string | null
          type?: Database["public"]["Enums"]["adjustment_type"]
          user_id?: string
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "adjustments_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "adjustments_evidence_id_fkey"
            columns: ["evidence_id"]
            isOneToOne: false
            referencedRelation: "evidence_photos"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "adjustments_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "adjustments_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      alarm_calls: {
        Row: {
          alarm_id: string | null
          created_at: string
          error: string | null
          id: string
          kind: string
          sid: string | null
          status: string
          to_masked: string | null
          user_id: string
        }
        Insert: {
          alarm_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          kind: string
          sid?: string | null
          status: string
          to_masked?: string | null
          user_id: string
        }
        Update: {
          alarm_id?: string | null
          created_at?: string
          error?: string | null
          id?: string
          kind?: string
          sid?: string | null
          status?: string
          to_masked?: string | null
          user_id?: string
        }
        Relationships: []
      }
      alza_boxes: {
        Row: {
          active: boolean
          address: string | null
          article_url: string | null
          code: string | null
          created_at: string
          description: string | null
          details_checked_at: string | null
          id: string
          lat: number | null
          lng: number | null
          name: string
          notes: string | null
          parcel_shop_id: number | null
          photo_url: string | null
          updated_at: string
        }
        Insert: {
          active?: boolean
          address?: string | null
          article_url?: string | null
          code?: string | null
          created_at?: string
          description?: string | null
          details_checked_at?: string | null
          id?: string
          lat?: number | null
          lng?: number | null
          name: string
          notes?: string | null
          parcel_shop_id?: number | null
          photo_url?: string | null
          updated_at?: string
        }
        Update: {
          active?: boolean
          address?: string | null
          article_url?: string | null
          code?: string | null
          created_at?: string
          description?: string | null
          details_checked_at?: string | null
          id?: string
          lat?: number | null
          lng?: number | null
          name?: string
          notes?: string | null
          parcel_shop_id?: number | null
          photo_url?: string | null
          updated_at?: string
        }
        Relationships: []
      }
      box_sync_runs: {
        Row: {
          added: number | null
          deactivated: number | null
          details: number | null
          id: string
          listed: number | null
          note: string | null
          ok: boolean
          ran_at: string
          source: string
        }
        Insert: {
          added?: number | null
          deactivated?: number | null
          details?: number | null
          id?: string
          listed?: number | null
          note?: string | null
          ok?: boolean
          ran_at?: string
          source?: string
        }
        Update: {
          added?: number | null
          deactivated?: number | null
          details?: number | null
          id?: string
          listed?: number | null
          note?: string | null
          ok?: boolean
          ran_at?: string
          source?: string
        }
        Relationships: []
      }
      audit_log: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          detail: Json | null
          entity: string
          entity_id: string | null
          id: string
          workspace_id: string | null
        }
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          detail?: Json | null
          entity: string
          entity_id?: string | null
          id?: string
          workspace_id?: string | null
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          detail?: Json | null
          entity?: string
          entity_id?: string | null
          id?: string
          workspace_id?: string | null
        }
        Relationships: []
      }
      box_notes: {
        Row: {
          box_id: string
          created_at: string
          created_by: string
          id: string
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
          text: string
          workspace_id: string
        }
        Insert: {
          box_id: string
          created_at?: string
          created_by: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          text: string
          workspace_id: string
        }
        Update: {
          box_id?: string
          created_at?: string
          created_by?: string
          id?: string
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
          text?: string
          workspace_id?: string
        }
        Relationships: []
      }
      box_stop_items: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note: string | null
          package_code: string | null
          return_to_depot: boolean
          stop_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note?: string | null
          package_code?: string | null
          return_to_depot?: boolean
          stop_id?: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note?: string | null
          package_code?: string | null
          return_to_depot?: boolean
          stop_id?: string
          workspace_id?: string
        }
        Relationships: []
      }
      car_sims: {
        Row: {
          car_id: string | null
          created_at: string
          iccid: string | null
          id: string
          kiosk_password: string | null
          label: string | null
          manager_fields: string[]
          note: string | null
          phone: string | null
          pin: string | null
          pin2: string | null
          puk: string | null
          puk2: string | null
          updated_at: string
          updated_by: string | null
          workspace_id: string
        }
        Insert: {
          car_id?: string | null
          created_at?: string
          iccid?: string | null
          id?: string
          kiosk_password?: string | null
          label?: string | null
          manager_fields?: string[]
          note?: string | null
          phone?: string | null
          pin?: string | null
          pin2?: string | null
          puk?: string | null
          puk2?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id: string
        }
        Update: {
          car_id?: string | null
          created_at?: string
          iccid?: string | null
          id?: string
          kiosk_password?: string | null
          label?: string | null
          manager_fields?: string[]
          note?: string | null
          phone?: string | null
          pin?: string | null
          pin2?: string | null
          puk?: string | null
          puk2?: string | null
          updated_at?: string
          updated_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_sims_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
        ]
      }
      box_stop_field_photos: {
        Row: {
          created_at: string
          created_by: string | null
          field: string
          id: string
          stop_id: string
          storage_path: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          field: string
          id?: string
          stop_id: string
          storage_path?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          field?: string
          id?: string
          stop_id?: string
          storage_path?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "box_stop_field_photos_stop_id_fkey"
            columns: ["stop_id"]
            isOneToOne: false
            referencedRelation: "box_sheet_stops"
            referencedColumns: ["id"]
          },
        ]
      }
      box_stop_item_photos: {
        Row: {
          created_at: string
          id: string
          item_id: string
          storage_path: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          item_id: string
          storage_path?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          item_id?: string
          storage_path?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "box_stop_item_photos_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "box_stop_items"
            referencedColumns: ["id"]
          },
        ]
      }
      box_issue_reports: {
        Row: {
          box_code: string | null
          box_id: string | null
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note: string | null
          resolved_at: string | null
          resolved_by: string | null
          stop_id: string | null
          workspace_id: string
        }
        Insert: {
          box_code?: string | null
          box_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          stop_id?: string | null
          workspace_id: string
        }
        Update: {
          box_code?: string | null
          box_id?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          stop_id?: string | null
          workspace_id?: string
        }
        Relationships: []
      }
      box_issue_photos: {
        Row: {
          created_at: string
          id: string
          report_id: string
          storage_path: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          report_id: string
          storage_path?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          report_id?: string
          storage_path?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "box_issue_photos_report_id_fkey"
            columns: ["report_id"]
            isOneToOne: false
            referencedRelation: "box_issue_reports"
            referencedColumns: ["id"]
          },
        ]
      }
      box_sheet_stop_photos: {
        Row: {
          ai_result: Json | null
          created_at: string
          id: string
          sent_at: string | null
          stop_id: string
          storage_path: string | null
          workspace_id: string
        }
        Insert: {
          ai_result?: Json | null
          created_at?: string
          id?: string
          sent_at?: string | null
          stop_id: string
          storage_path?: string | null
          workspace_id: string
        }
        Update: {
          ai_result?: Json | null
          created_at?: string
          id?: string
          sent_at?: string | null
          stop_id?: string
          storage_path?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "box_sheet_stop_photos_stop_id_fkey"
            columns: ["stop_id"]
            isOneToOne: false
            referencedRelation: "box_sheet_stops"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "box_sheet_stop_photos_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      box_unmapped_messages: {
        Row: {
          box_code: string | null
          created_at: string
          created_by: string | null
          id: string
          resolved_at: string | null
          resolved_by: string | null
          stop_id: string | null
          text: string
          text_key: string
          workspace_id: string
        }
        Insert: {
          box_code?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          stop_id?: string | null
          text: string
          text_key: string
          workspace_id: string
        }
        Update: {
          box_code?: string | null
          created_at?: string
          created_by?: string | null
          id?: string
          resolved_at?: string | null
          resolved_by?: string | null
          stop_id?: string | null
          text?: string
          text_key?: string
          workspace_id?: string
        }
        Relationships: []
      }
      box_sheet_stops: {
        Row: {
          box_code: string | null
          box_id: string | null
          box_name: string | null
          cancelled: number
          created_at: string
          damaged: number
          do_not_place: number
          invalid_code: number
          done_at: string | null
          id: string
          left_on_car: number
          missorted: number
          nf: number
          note: string | null
          oversize: number
          placed: number
          returned: number
          seq: number
          sheet_id: string
          shortage: number
          workspace_id: string
        }
        Insert: {
          box_code?: string | null
          box_id?: string | null
          box_name?: string | null
          cancelled?: number
          created_at?: string
          damaged?: number
          do_not_place?: number
          invalid_code?: number
          done_at?: string | null
          id?: string
          left_on_car?: number
          missorted?: number
          nf?: number
          note?: string | null
          oversize?: number
          placed?: number
          returned?: number
          seq?: number
          sheet_id: string
          shortage?: number
          workspace_id: string
        }
        Update: {
          box_code?: string | null
          box_id?: string | null
          box_name?: string | null
          cancelled?: number
          created_at?: string
          damaged?: number
          do_not_place?: number
          invalid_code?: number
          done_at?: string | null
          id?: string
          left_on_car?: number
          missorted?: number
          nf?: number
          note?: string | null
          oversize?: number
          placed?: number
          returned?: number
          seq?: number
          sheet_id?: string
          shortage?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "box_sheet_stops_box_id_fkey"
            columns: ["box_id"]
            isOneToOne: false
            referencedRelation: "alza_boxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "box_sheet_stops_sheet_id_fkey"
            columns: ["sheet_id"]
            isOneToOne: false
            referencedRelation: "box_sheets"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "box_sheet_stops_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      box_sheets: {
        Row: {
          car_id: string | null
          comp_bu: number
          comp_hb: number
          comp_note: string | null
          comp_r: number
          comp_szh: number
          created_at: string
          end_time: string | null
          id: string
          ret_c: number
          ret_d: number
          ret_e: number
          ret_m: number
          start_time: string | null
          status: Database["public"]["Enums"]["box_sheet_status"]
          submitted_at: string | null
          updated_at: string
          user_id: string
          wh_crates_no_label: number
          wh_note: string | null
          wh_packages_no_label: number
          wh_pallet_items: number
          work_date: string
          workspace_id: string
        }
        Insert: {
          car_id?: string | null
          comp_bu?: number
          comp_hb?: number
          comp_note?: string | null
          comp_r?: number
          comp_szh?: number
          created_at?: string
          end_time?: string | null
          id?: string
          ret_c?: number
          ret_d?: number
          ret_e?: number
          ret_m?: number
          start_time?: string | null
          status?: Database["public"]["Enums"]["box_sheet_status"]
          submitted_at?: string | null
          updated_at?: string
          user_id: string
          wh_crates_no_label?: number
          wh_note?: string | null
          wh_packages_no_label?: number
          wh_pallet_items?: number
          work_date: string
          workspace_id: string
        }
        Update: {
          car_id?: string | null
          comp_bu?: number
          comp_hb?: number
          comp_note?: string | null
          comp_r?: number
          comp_szh?: number
          created_at?: string
          end_time?: string | null
          id?: string
          ret_c?: number
          ret_d?: number
          ret_e?: number
          ret_m?: number
          start_time?: string | null
          status?: Database["public"]["Enums"]["box_sheet_status"]
          submitted_at?: string | null
          updated_at?: string
          user_id?: string
          wh_crates_no_label?: number
          wh_note?: string | null
          wh_packages_no_label?: number
          wh_pallet_items?: number
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "box_sheets_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "box_sheets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "box_sheets_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      car_categories: {
        Row: {
          box_sheet: boolean
          created_at: string
          crew_size: number
          id: string
          name: string
          sort_order: number
          workspace_id: string
        }
        Insert: {
          box_sheet?: boolean
          created_at?: string
          crew_size?: number
          id?: string
          name: string
          sort_order?: number
          workspace_id: string
        }
        Update: {
          box_sheet?: boolean
          created_at?: string
          crew_size?: number
          id?: string
          name?: string
          sort_order?: number
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_categories_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      car_inspection_photos: {
        Row: {
          created_at: string
          gps_lat: number | null
          gps_lng: number | null
          id: string
          inspection_id: string
          storage_path: string
          taken_at: string
          view: Database["public"]["Enums"]["inspection_view"]
          workspace_id: string
        }
        Insert: {
          created_at?: string
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          inspection_id: string
          storage_path: string
          taken_at?: string
          view: Database["public"]["Enums"]["inspection_view"]
          workspace_id: string
        }
        Update: {
          created_at?: string
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          inspection_id?: string
          storage_path?: string
          taken_at?: string
          view?: Database["public"]["Enums"]["inspection_view"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_inspection_photos_inspection_id_fkey"
            columns: ["inspection_id"]
            isOneToOne: false
            referencedRelation: "car_inspections"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_inspection_photos_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      car_inspections: {
        Row: {
          car_id: string
          completed_at: string | null
          created_at: string
          gps_lat: number | null
          gps_lng: number | null
          id: string
          reason: Database["public"]["Enums"]["inspection_reason"]
          user_id: string
          work_date: string
          workspace_id: string
        }
        Insert: {
          car_id: string
          completed_at?: string | null
          created_at?: string
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          reason: Database["public"]["Enums"]["inspection_reason"]
          user_id: string
          work_date: string
          workspace_id: string
        }
        Update: {
          car_id?: string
          completed_at?: string | null
          created_at?: string
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          reason?: Database["public"]["Enums"]["inspection_reason"]
          user_id?: string
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_inspections_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_inspections_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_inspections_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      car_issues: {
        Row: {
          car_id: string
          created_at: string
          id: string
          note: string
          photo_path: string | null
          resolved_at: string | null
          resolved_by: string | null
          status: Database["public"]["Enums"]["car_issue_status"]
          user_id: string
          workspace_id: string
        }
        Insert: {
          car_id: string
          created_at?: string
          id?: string
          note: string
          photo_path?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["car_issue_status"]
          user_id: string
          workspace_id: string
        }
        Update: {
          car_id?: string
          created_at?: string
          id?: string
          note?: string
          photo_path?: string | null
          resolved_at?: string | null
          resolved_by?: string | null
          status?: Database["public"]["Enums"]["car_issue_status"]
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "car_issues_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_issues_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_issues_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "car_issues_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      cars: {
        Row: {
          active: boolean
          category_id: string | null
          created_at: string
          fuel_type: string
          id: string
          label: string | null
          plate: string
          qr_token: string
          workspace_id: string
        }
        Insert: {
          active?: boolean
          category_id?: string | null
          created_at?: string
          fuel_type?: string
          id?: string
          label?: string | null
          plate: string
          qr_token?: string
          workspace_id: string
        }
        Update: {
          active?: boolean
          category_id?: string | null
          created_at?: string
          fuel_type?: string
          id?: string
          label?: string | null
          plate?: string
          qr_token?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cars_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "car_categories"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cars_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      check_ins: {
        Row: {
          car_id: string
          checked_in_at: string
          checked_out_at: string | null
          created_at: string
          crew_conflict: boolean
          crew_key: string | null
          first_checked_in_at: string | null
          gps_lat: number | null
          gps_lng: number | null
          id: string
          inspection_alert_sent_at: string | null
          inspection_crew_reminded_at: string | null
          inspection_crew_reminders: number
          inspection_help_requested_at: string | null
          inspection_waive_note: string | null
          inspection_waived_at: string | null
          inspection_waived_by: string | null
          manual_checkin: boolean
          out_gps_lat: number | null
          out_gps_lng: number | null
          out_outside_geofence: boolean
          outside_geofence: boolean
          prev_car_id: string | null
          switch_reason: string | null
          user_id: string
          work_date: string
          workspace_id: string
        }
        Insert: {
          car_id: string
          checked_in_at?: string
          checked_out_at?: string | null
          created_at?: string
          crew_conflict?: boolean
          crew_key?: string | null
          first_checked_in_at?: string | null
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          inspection_alert_sent_at?: string | null
          inspection_crew_reminded_at?: string | null
          inspection_crew_reminders?: number
          inspection_help_requested_at?: string | null
          inspection_waive_note?: string | null
          inspection_waived_at?: string | null
          inspection_waived_by?: string | null
          manual_checkin?: boolean
          out_gps_lat?: number | null
          out_gps_lng?: number | null
          out_outside_geofence?: boolean
          outside_geofence?: boolean
          prev_car_id?: string | null
          switch_reason?: string | null
          user_id: string
          work_date: string
          workspace_id: string
        }
        Update: {
          car_id?: string
          checked_in_at?: string
          checked_out_at?: string | null
          created_at?: string
          crew_conflict?: boolean
          crew_key?: string | null
          first_checked_in_at?: string | null
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          inspection_alert_sent_at?: string | null
          inspection_crew_reminded_at?: string | null
          inspection_crew_reminders?: number
          inspection_help_requested_at?: string | null
          inspection_waive_note?: string | null
          inspection_waived_at?: string | null
          inspection_waived_by?: string | null
          manual_checkin?: boolean
          out_gps_lat?: number | null
          out_gps_lng?: number | null
          out_outside_geofence?: boolean
          outside_geofence?: boolean
          prev_car_id?: string | null
          switch_reason?: string | null
          user_id?: string
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "check_ins_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_ins_inspection_waived_by_fkey"
            columns: ["inspection_waived_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_ins_prev_car_id_fkey"
            columns: ["prev_car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_ins_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "check_ins_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      cleaning_photos: {
        Row: {
          cleaning_id: string
          created_at: string
          created_by: string | null
          id: string
          storage_path: string
          workspace_id: string
        }
        Insert: {
          cleaning_id: string
          created_at?: string
          created_by?: string | null
          id?: string
          storage_path: string
          workspace_id: string
        }
        Update: {
          cleaning_id?: string
          created_at?: string
          created_by?: string | null
          id?: string
          storage_path?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cleaning_photos_cleaning_id_fkey"
            columns: ["cleaning_id"]
            isOneToOne: false
            referencedRelation: "cleanings"
            referencedColumns: ["id"]
          },
        ]
      }
      cleanings: {
        Row: {
          car_id: string
          created_at: string
          done: boolean
          gps_lat: number | null
          gps_lng: number | null
          id: string
          user_id: string
          work_date: string
          workspace_id: string
        }
        Insert: {
          car_id: string
          created_at?: string
          done?: boolean
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          user_id: string
          work_date: string
          workspace_id: string
        }
        Update: {
          car_id?: string
          created_at?: string
          done?: boolean
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          user_id?: string
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "cleanings_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cleanings_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "cleanings_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      client_errors: {
        Row: {
          build: string | null
          created_at: string
          id: string
          message: string
          path: string | null
          stack: string | null
          user_agent: string | null
          user_id: string | null
          workspace_id: string | null
        }
        Insert: {
          build?: string | null
          created_at?: string
          id?: string
          message: string
          path?: string | null
          stack?: string | null
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string | null
        }
        Update: {
          build?: string | null
          created_at?: string
          id?: string
          message?: string
          path?: string | null
          stack?: string | null
          user_agent?: string | null
          user_id?: string | null
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "client_errors_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      evidence_photos: {
        Row: {
          car_id: string | null
          category: Database["public"]["Enums"]["evidence_category"]
          created_at: string
          created_by: string | null
          id: string
          note: string | null
          photo_path: string | null
          taken_at: string
          workspace_id: string
        }
        Insert: {
          car_id?: string | null
          category: Database["public"]["Enums"]["evidence_category"]
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          photo_path?: string | null
          taken_at?: string
          workspace_id: string
        }
        Update: {
          car_id?: string | null
          category?: Database["public"]["Enums"]["evidence_category"]
          created_at?: string
          created_by?: string | null
          id?: string
          note?: string | null
          photo_path?: string | null
          taken_at?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "evidence_photos_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_photos_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "evidence_photos_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      feedback: {
        Row: {
          created_at: string
          id: string
          kind: string
          resolved_at: string | null
          resolved_by: string | null
          status: string
          text: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          id?: string
          kind: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          text: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          id?: string
          kind?: string
          resolved_at?: string | null
          resolved_by?: string | null
          status?: string
          text?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "feedback_resolved_by_fkey"
            columns: ["resolved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "feedback_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      fuel_logs: {
        Row: {
          amount: number | null
          car_id: string
          consumption: number | null
          created_at: string
          fuel_date: string | null
          gps_lat: number | null
          gps_lng: number | null
          id: string
          km_warning: boolean
          liters: number | null
          location: string | null
          ocr_amount: number | null
          ocr_date: string | null
          ocr_liters: number | null
          ocr_location: string | null
          odometer_km: number
          photo_path: string | null
          taken_at: string
          user_id: string
          verified: boolean
          work_date: string
          workspace_id: string
        }
        Insert: {
          amount?: number | null
          car_id: string
          consumption?: number | null
          created_at?: string
          fuel_date?: string | null
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          km_warning?: boolean
          liters?: number | null
          location?: string | null
          ocr_amount?: number | null
          ocr_date?: string | null
          ocr_liters?: number | null
          ocr_location?: string | null
          odometer_km: number
          photo_path?: string | null
          taken_at?: string
          user_id: string
          verified?: boolean
          work_date: string
          workspace_id: string
        }
        Update: {
          amount?: number | null
          car_id?: string
          consumption?: number | null
          created_at?: string
          fuel_date?: string | null
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          km_warning?: boolean
          liters?: number | null
          location?: string | null
          ocr_amount?: number | null
          ocr_date?: string | null
          ocr_liters?: number | null
          ocr_location?: string | null
          odometer_km?: number
          photo_path?: string | null
          taken_at?: string
          user_id?: string
          verified?: boolean
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "fuel_logs_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fuel_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "fuel_logs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      help_sessions: {
        Row: {
          body_attrs: string | null
          ended_at: string | null
          ended_by: string | null
          html_attrs: string | null
          id: string
          last_seen_at: string
          note: string | null
          path: string | null
          snapshot_html: string | null
          started_at: string
          user_id: string
          viewport_h: number | null
          viewport_w: number | null
          workspace_id: string
        }
        Insert: {
          body_attrs?: string | null
          ended_at?: string | null
          ended_by?: string | null
          html_attrs?: string | null
          id?: string
          last_seen_at?: string
          note?: string | null
          path?: string | null
          snapshot_html?: string | null
          started_at?: string
          user_id: string
          viewport_h?: number | null
          viewport_w?: number | null
          workspace_id: string
        }
        Update: {
          body_attrs?: string | null
          ended_at?: string | null
          ended_by?: string | null
          html_attrs?: string | null
          id?: string
          last_seen_at?: string
          note?: string | null
          path?: string | null
          snapshot_html?: string | null
          started_at?: string
          user_id?: string
          viewport_h?: number | null
          viewport_w?: number | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "help_sessions_ended_by_fkey"
            columns: ["ended_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "help_sessions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "help_sessions_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      incidents: {
        Row: {
          car_id: string | null
          created_at: string
          gps_lat: number | null
          gps_lng: number | null
          id: string
          note: string | null
          photo_path: string | null
          taken_at: string
          user_id: string
          work_date: string
          workspace_id: string
        }
        Insert: {
          car_id?: string | null
          created_at?: string
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          note?: string | null
          photo_path?: string | null
          taken_at?: string
          user_id: string
          work_date: string
          workspace_id: string
        }
        Update: {
          car_id?: string | null
          created_at?: string
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          note?: string | null
          photo_path?: string | null
          taken_at?: string
          user_id?: string
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "incidents_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "incidents_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      inspection_reminders: {
        Row: {
          car_id: string
          created_at: string
          id: string
          last_notified_at: string | null
          left_zone_at: string
          left_zone_by: string | null
          notify_count: number
          resolved_at: string | null
          work_date: string
          workspace_id: string
        }
        Insert: {
          car_id: string
          created_at?: string
          id?: string
          last_notified_at?: string | null
          left_zone_at?: string
          left_zone_by?: string | null
          notify_count?: number
          resolved_at?: string | null
          work_date: string
          workspace_id: string
        }
        Update: {
          car_id?: string
          created_at?: string
          id?: string
          last_notified_at?: string | null
          left_zone_at?: string
          left_zone_by?: string | null
          notify_count?: number
          resolved_at?: string | null
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "inspection_reminders_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspection_reminders_left_zone_by_fkey"
            columns: ["left_zone_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "inspection_reminders_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      internal_config: {
        Row: {
          key: string
          value: string
        }
        Insert: {
          key: string
          value: string
        }
        Update: {
          key?: string
          value?: string
        }
        Relationships: []
      }
      invites: {
        Row: {
          created_at: string
          created_by: string | null
          email: string | null
          email_sent_at: string | null
          expires_at: string
          full_name: string | null
          id: string
          placeholder_id: string | null
          role: Database["public"]["Enums"]["user_role"]
          used_at: string | null
          used_by: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          email?: string | null
          email_sent_at?: string | null
          expires_at?: string
          full_name?: string | null
          id?: string
          placeholder_id?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          used_at?: string | null
          used_by?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          email?: string | null
          email_sent_at?: string | null
          expires_at?: string
          full_name?: string | null
          id?: string
          placeholder_id?: string | null
          role?: Database["public"]["Enums"]["user_role"]
          used_at?: string | null
          used_by?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "invites_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_placeholder_id_fkey"
            columns: ["placeholder_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "invites_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      manager_workspaces: {
        Row: {
          created_at: string
          manager_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          manager_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          manager_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "manager_workspaces_manager_id_fkey"
            columns: ["manager_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "manager_workspaces_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      payroll_locks: {
        Row: {
          locked_at: string
          locked_by: string | null
          workspace_id: string
          ym: string
        }
        Insert: {
          locked_at?: string
          locked_by?: string | null
          workspace_id: string
          ym: string
        }
        Update: {
          locked_at?: string
          locked_by?: string | null
          workspace_id?: string
          ym?: string
        }
        Relationships: [
          {
            foreignKeyName: "payroll_locks_locked_by_fkey"
            columns: ["locked_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "payroll_locks_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      photo_proofs: {
        Row: {
          id: string
          sha256: string
          storage_path: string
          taken_at: string
          user_id: string | null
          workspace_id: string
        }
        Insert: {
          id?: string
          sha256: string
          storage_path: string
          taken_at?: string
          user_id?: string | null
          workspace_id: string
        }
        Update: {
          id?: string
          sha256?: string
          storage_path?: string
          taken_at?: string
          user_id?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "photo_proofs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "photo_proofs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          approved_at: string | null
          approved_by: string | null
          created_at: string
          email: string | null
          full_name: string | null
          id: string
          pay_amount: number | null
          pay_type: Database["public"]["Enums"]["pay_type"] | null
          phone: string | null
          role: Database["public"]["Enums"]["user_role"] | null
          status: Database["public"]["Enums"]["user_status"]
          workspace_id: string | null
        }
        Insert: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id: string
          pay_amount?: number | null
          pay_type?: Database["public"]["Enums"]["pay_type"] | null
          phone?: string | null
          role?: Database["public"]["Enums"]["user_role"] | null
          status?: Database["public"]["Enums"]["user_status"]
          workspace_id?: string | null
        }
        Update: {
          approved_at?: string | null
          approved_by?: string | null
          created_at?: string
          email?: string | null
          full_name?: string | null
          id?: string
          pay_amount?: number | null
          pay_type?: Database["public"]["Enums"]["pay_type"] | null
          phone?: string | null
          role?: Database["public"]["Enums"]["user_role"] | null
          status?: Database["public"]["Enums"]["user_status"]
          workspace_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "profiles_approved_by_fkey"
            columns: ["approved_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "profiles_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      push_subscriptions: {
        Row: {
          auth: string
          created_at: string
          endpoint: string
          id: string
          p256dh: string
          user_id: string
        }
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "push_subscriptions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      route_names: {
        Row: {
          active: boolean
          code: string
          created_at: string
          id: string
          is_relief: boolean
          plan_imported_at: string | null
          plan_source: string | null
          planned_end: string | null
          planned_start: string | null
          sort_order: number
          valid_from: string | null
          valid_to: string | null
          stops_notified_at: string | null
          workspace_id: string
          plan_back_km: number | null
          plan_km: number | null
        }
        Insert: {
          active?: boolean
          code: string
          created_at?: string
          id?: string
          is_relief?: boolean
          plan_imported_at?: string | null
          plan_source?: string | null
          planned_end?: string | null
          planned_start?: string | null
          sort_order?: number
          valid_from?: string | null
          valid_to?: string | null
          stops_notified_at?: string | null
          workspace_id: string
          plan_back_km?: number | null
          plan_km?: number | null
        }
        Update: {
          active?: boolean
          code?: string
          created_at?: string
          id?: string
          is_relief?: boolean
          plan_imported_at?: string | null
          plan_source?: string | null
          planned_end?: string | null
          planned_start?: string | null
          sort_order?: number
          valid_from?: string | null
          valid_to?: string | null
          stops_notified_at?: string | null
          workspace_id?: string
          plan_back_km?: number | null
          plan_km?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "route_names_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      route_runs: {
        Row: {
          car_id: string
          current_box_id: string | null
          current_index: number
          current_stop_id: string | null
          id: string
          round: number
          route_id: string
          updated_at: string
          updated_by: string | null
          work_date: string
          workspace_id: string
        }
        Insert: {
          car_id: string
          current_box_id?: string | null
          current_index?: number
          current_stop_id?: string | null
          id?: string
          round?: number
          route_id: string
          updated_at?: string
          updated_by?: string | null
          work_date: string
          workspace_id: string
        }
        Update: {
          car_id?: string
          current_box_id?: string | null
          current_index?: number
          current_stop_id?: string | null
          id?: string
          round?: number
          route_id?: string
          updated_at?: string
          updated_by?: string | null
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "route_runs_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_runs_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "route_names"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_runs_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_runs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      route_stop_logs: {
        Row: {
          box_id: string
          car_id: string
          delay_reason: string | null
          done_at: string
          id: string
          late_minutes: number | null
          round: number
          route_id: string
          stop_index: number
          user_id: string
          work_date: string
          workspace_id: string
        }
        Insert: {
          box_id: string
          car_id: string
          delay_reason?: string | null
          done_at?: string
          id?: string
          late_minutes?: number | null
          round?: number
          route_id: string
          stop_index: number
          user_id: string
          work_date: string
          workspace_id: string
        }
        Update: {
          box_id?: string
          car_id?: string
          delay_reason?: string | null
          done_at?: string
          id?: string
          late_minutes?: number | null
          round?: number
          route_id?: string
          stop_index?: number
          user_id?: string
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "route_stop_logs_box_id_fkey"
            columns: ["box_id"]
            isOneToOne: false
            referencedRelation: "alza_boxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stop_logs_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stop_logs_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "route_names"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stop_logs_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stop_logs_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      route_plan_versions: {
        Row: {
          code: string
          id: string
          imported_at: string
          imported_by: string | null
          planned_end: string | null
          planned_start: string | null
          route_id: string | null
          source: string | null
          stops: Json
          workspace_id: string
          back_km: number | null
          plan_km: number | null
        }
        Insert: {
          code: string
          id?: string
          imported_at?: string
          imported_by?: string | null
          planned_end?: string | null
          planned_start?: string | null
          route_id?: string | null
          source?: string | null
          stops?: Json
          workspace_id: string
          back_km?: number | null
          plan_km?: number | null
        }
        Update: {
          code?: string
          id?: string
          imported_at?: string
          imported_by?: string | null
          planned_end?: string | null
          planned_start?: string | null
          route_id?: string | null
          source?: string | null
          stops?: Json
          workspace_id?: string
          back_km?: number | null
          plan_km?: number | null
        }
        Relationships: []
      }
      route_stops: {
        Row: {
          box_id: string
          created_at: string
          deadline: string | null
          eta: string | null
          etd: string | null
          id: string
          moved_from_order: number | null
          moved_from_route_id: string | null
          route_id: string
          sort_order: number
          workspace_id: string
          dist_prev_km: number | null
        }
        Insert: {
          box_id: string
          created_at?: string
          deadline?: string | null
          eta?: string | null
          etd?: string | null
          id?: string
          moved_from_order?: number | null
          moved_from_route_id?: string | null
          route_id: string
          sort_order?: number
          workspace_id: string
          dist_prev_km?: number | null
        }
        Update: {
          box_id?: string
          created_at?: string
          deadline?: string | null
          eta?: string | null
          etd?: string | null
          id?: string
          moved_from_order?: number | null
          moved_from_route_id?: string | null
          route_id?: string
          sort_order?: number
          workspace_id?: string
          dist_prev_km?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "route_stops_box_id_fkey"
            columns: ["box_id"]
            isOneToOne: false
            referencedRelation: "alza_boxes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stops_moved_from_route_id_fkey"
            columns: ["moved_from_route_id"]
            isOneToOne: false
            referencedRelation: "route_names"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stops_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "route_names"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "route_stops_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      setoff_alarms: {
        Row: {
          call_count: number
          call_token: string | null
          deadline: string
          dismissed_at: string | null
          ended_reason: string | null
          fired_at: string
          id: string
          last_call_at: string | null
          last_push_at: string
          missing: Json
          push_count: number
          rule_id: string
          scope: string
          seen_at: string | null
          user_id: string
          work_date: string
          workspace_id: string
        }
        Insert: {
          call_count?: number
          call_token?: string | null
          deadline: string
          dismissed_at?: string | null
          ended_reason?: string | null
          fired_at?: string
          id?: string
          last_call_at?: string | null
          last_push_at?: string
          missing?: Json
          push_count?: number
          rule_id: string
          scope: string
          seen_at?: string | null
          user_id: string
          work_date: string
          workspace_id: string
        }
        Update: {
          call_count?: number
          call_token?: string | null
          deadline?: string
          dismissed_at?: string | null
          ended_reason?: string | null
          fired_at?: string
          id?: string
          last_call_at?: string | null
          last_push_at?: string
          missing?: Json
          push_count?: number
          rule_id?: string
          scope?: string
          seen_at?: string | null
          user_id?: string
          work_date?: string
          workspace_id?: string
        }
        Relationships: []
      }
      setoff_alert_rules: {
        Row: {
          call: boolean
          created_at: string
          deadline: string
          enabled: boolean
          id: string
          last_fired_on: string | null
          loud: boolean
          scope: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          call?: boolean
          created_at?: string
          deadline: string
          enabled?: boolean
          id?: string
          last_fired_on?: string | null
          loud?: boolean
          scope?: string
          user_id: string
          workspace_id: string
        }
        Update: {
          call?: boolean
          created_at?: string
          deadline?: string
          enabled?: boolean
          id?: string
          last_fired_on?: string | null
          loud?: boolean
          scope?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "setoff_alert_rules_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setoff_alert_rules_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      shifts: {
        Row: {
          car_id: string
          created_at: string
          created_by: string | null
          driver_id: string | null
          id: string
          is_box: boolean | null
          loader_id: string | null
          round: number
          route_id: string | null
          trainee_id: string | null
          work_date: string
          workspace_id: string
        }
        Insert: {
          car_id: string
          created_at?: string
          created_by?: string | null
          driver_id?: string | null
          id?: string
          is_box?: boolean | null
          loader_id?: string | null
          round?: number
          route_id?: string | null
          trainee_id?: string | null
          work_date: string
          workspace_id: string
        }
        Update: {
          car_id?: string
          created_at?: string
          created_by?: string | null
          driver_id?: string | null
          id?: string
          is_box?: boolean | null
          loader_id?: string | null
          round?: number
          route_id?: string | null
          trainee_id?: string | null
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "shifts_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_driver_id_fkey"
            columns: ["driver_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_loader_id_fkey"
            columns: ["loader_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "route_names"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_trainee_id_fkey"
            columns: ["trainee_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "shifts_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      status_event_photos: {
        Row: {
          created_at: string
          event_id: string
          id: string
          storage_path: string | null
          workspace_id: string
        }
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          storage_path?: string | null
          workspace_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          storage_path?: string | null
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "status_event_photos_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "status_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "status_event_photos_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      status_events: {
        Row: {
          at: string
          car_id: string | null
          confirmed_at: string | null
          created_at: string
          gps_lat: number | null
          gps_lng: number | null
          id: string
          kind: Database["public"]["Enums"]["status_kind"]
          note: string | null
          outside_geofence: boolean
          photo_path: string | null
          user_id: string
          work_date: string
          workspace_id: string
        }
        Insert: {
          at?: string
          car_id?: string | null
          confirmed_at?: string | null
          created_at?: string
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          kind: Database["public"]["Enums"]["status_kind"]
          note?: string | null
          outside_geofence?: boolean
          photo_path?: string | null
          user_id: string
          work_date: string
          workspace_id: string
        }
        Update: {
          at?: string
          car_id?: string | null
          confirmed_at?: string | null
          created_at?: string
          gps_lat?: number | null
          gps_lng?: number | null
          id?: string
          kind?: Database["public"]["Enums"]["status_kind"]
          note?: string | null
          outside_geofence?: boolean
          photo_path?: string | null
          user_id?: string
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "status_events_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "status_events_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "status_events_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      status_templates: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          kind: Database["public"]["Enums"]["status_kind"]
          sort_order: number
          text: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["status_kind"]
          sort_order?: number
          text: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: Database["public"]["Enums"]["status_kind"]
          sort_order?: number
          text?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "status_templates_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "status_templates_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      swap_requests: {
        Row: {
          created_at: string
          decided_at: string | null
          decided_by: string | null
          id: string
          note: string | null
          partner_decided_at: string | null
          partner_decision: Database["public"]["Enums"]["swap_status"]
          partner_id: string | null
          requested_by: string
          shift_id: string
          status: Database["public"]["Enums"]["swap_status"]
          workspace_id: string
        }
        Insert: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          partner_decided_at?: string | null
          partner_decision?: Database["public"]["Enums"]["swap_status"]
          partner_id?: string | null
          requested_by: string
          shift_id: string
          status?: Database["public"]["Enums"]["swap_status"]
          workspace_id: string
        }
        Update: {
          created_at?: string
          decided_at?: string | null
          decided_by?: string | null
          id?: string
          note?: string | null
          partner_decided_at?: string | null
          partner_decision?: Database["public"]["Enums"]["swap_status"]
          partner_id?: string | null
          requested_by?: string
          shift_id?: string
          status?: Database["public"]["Enums"]["swap_status"]
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "swap_requests_decided_by_fkey"
            columns: ["decided_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "swap_requests_partner_id_fkey"
            columns: ["partner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "swap_requests_requested_by_fkey"
            columns: ["requested_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "swap_requests_shift_id_fkey"
            columns: ["shift_id"]
            isOneToOne: false
            referencedRelation: "shifts"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "swap_requests_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspace_rate_history: {
        Row: {
          box_day_rate: number
          box_round2_day_rate: number
          box_trainee_day_rate: number
          created_at: string
          created_by: string | null
          driver_day_rate: number
          id: string
          loader_day_rate: number
          trainee_day_rate: number
          valid_from: string
          workspace_id: string
          xl_bonus_amount: number
          xl_bonus_over: number
        }
        Insert: {
          box_day_rate?: number
          box_round2_day_rate?: number
          box_trainee_day_rate?: number
          created_at?: string
          created_by?: string | null
          driver_day_rate: number
          id?: string
          loader_day_rate: number
          trainee_day_rate?: number
          valid_from: string
          workspace_id: string
          xl_bonus_amount?: number
          xl_bonus_over?: number
        }
        Update: {
          box_day_rate?: number
          box_round2_day_rate?: number
          box_trainee_day_rate?: number
          created_at?: string
          created_by?: string | null
          driver_day_rate?: number
          id?: string
          loader_day_rate?: number
          trainee_day_rate?: number
          valid_from?: string
          workspace_id?: string
          xl_bonus_amount?: number
          xl_bonus_over?: number
        }
        Relationships: [
          {
            foreignKeyName: "workspace_rate_history_created_by_fkey"
            columns: ["created_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "workspace_rate_history_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      workspaces: {
        Row: {
          arrival_whatsapp_group: string | null
          arrival_whatsapp_group_name: string | null
          box_day_rate: number
          box_round2_day_rate: number
          box_trainee_day_rate: number
          created_at: string
          depot_address: string | null
          depot_lat: number | null
          depot_lng: number | null
          depot_name: string
          driver_day_rate: number
          geo_lat: number | null
          geo_lng: number | null
          geo_radius_m: number | null
          id: string
          loader_day_rate: number
          name: string
          photo_retention_days: number
          require_inspection: boolean
          inspection_required_from: string | null
          trainee_day_rate: number
          xl_bonus_amount: number
          xl_bonus_over: number
        }
        Insert: {
          arrival_whatsapp_group?: string | null
          arrival_whatsapp_group_name?: string | null
          box_day_rate?: number
          box_round2_day_rate?: number
          box_trainee_day_rate?: number
          created_at?: string
          depot_address?: string | null
          depot_lat?: number | null
          depot_lng?: number | null
          depot_name?: string
          driver_day_rate?: number
          geo_lat?: number | null
          geo_lng?: number | null
          geo_radius_m?: number | null
          id?: string
          loader_day_rate?: number
          name: string
          photo_retention_days?: number
          require_inspection?: boolean
          inspection_required_from?: string | null
          trainee_day_rate?: number
          xl_bonus_amount?: number
          xl_bonus_over?: number
        }
        Update: {
          arrival_whatsapp_group?: string | null
          arrival_whatsapp_group_name?: string | null
          box_day_rate?: number
          box_round2_day_rate?: number
          box_trainee_day_rate?: number
          created_at?: string
          depot_address?: string | null
          depot_lat?: number | null
          depot_lng?: number | null
          depot_name?: string
          driver_day_rate?: number
          geo_lat?: number | null
          geo_lng?: number | null
          geo_radius_m?: number | null
          id?: string
          loader_day_rate?: number
          name?: string
          photo_retention_days?: number
          require_inspection?: boolean
          inspection_required_from?: string | null
          trainee_day_rate?: number
          xl_bonus_amount?: number
          xl_bonus_over?: number
        }
        Relationships: []
      }
      xl_day_results: {
        Row: {
          car_id: string
          created_at: string
          id: string
          note: string | null
          route_code: string | null
          source: string
          success_count: number
          updated_at: string
          updated_by: string | null
          work_date: string
          workspace_id: string
        }
        Insert: {
          car_id: string
          created_at?: string
          id?: string
          note?: string | null
          route_code?: string | null
          source?: string
          success_count: number
          updated_at?: string
          updated_by?: string | null
          work_date: string
          workspace_id: string
        }
        Update: {
          car_id?: string
          created_at?: string
          id?: string
          note?: string | null
          route_code?: string | null
          source?: string
          success_count?: number
          updated_at?: string
          updated_by?: string | null
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "xl_day_results_car_id_fkey"
            columns: ["car_id"]
            isOneToOne: false
            referencedRelation: "cars"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "xl_day_results_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      person_notes: {
        Row: {
          created_at: string
          created_by: string | null
          id: string
          kind: string
          note_date: string
          text: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind: string
          note_date?: string
          text: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          id?: string
          kind?: string
          note_date?: string
          text?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "person_notes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "person_notes_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      absences: {
        Row: {
          created_at: string
          created_by: string | null
          from_date: string
          id: string
          kind: string
          note: string | null
          to_date: string
          user_id: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          created_by?: string | null
          from_date: string
          id?: string
          kind: string
          note?: string | null
          to_date: string
          user_id: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          from_date?: string
          id?: string
          kind?: string
          note?: string | null
          to_date?: string
          user_id?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "absences_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "absences_workspace_id_fkey"
            columns: ["workspace_id"]
            isOneToOne: false
            referencedRelation: "workspaces"
            referencedColumns: ["id"]
          },
        ]
      }
      route_claims: {
        Row: {
          car_id: string | null
          created_at: string
          id: string
          round: number
          route_id: string | null
          user_id: string
          work_date: string
          workspace_id: string
        }
        Insert: {
          car_id?: string | null
          created_at?: string
          id?: string
          round: number
          route_id?: string | null
          user_id: string
          work_date: string
          workspace_id: string
        }
        Update: {
          car_id?: string | null
          created_at?: string
          id?: string
          round?: number
          route_id?: string | null
          user_id?: string
          work_date?: string
          workspace_id?: string
        }
        Relationships: []
      }
      route_handovers: {
        Row: {
          created_at: string
          from_car: string | null
          from_user: string | null
          id: string
          reason: string | null
          round: number
          route_id: string
          stop_index: number | null
          to_car: string | null
          to_user: string
          work_date: string
          workspace_id: string
        }
        Insert: {
          created_at?: string
          from_car?: string | null
          from_user?: string | null
          id?: string
          reason?: string | null
          round: number
          route_id: string
          stop_index?: number | null
          to_car?: string | null
          to_user: string
          work_date: string
          workspace_id: string
        }
        Update: {
          created_at?: string
          from_car?: string | null
          from_user?: string | null
          id?: string
          reason?: string | null
          round?: number
          route_id?: string
          stop_index?: number | null
          to_car?: string | null
          to_user?: string
          work_date?: string
          workspace_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "route_handovers_route_id_fkey"
            columns: ["route_id"]
            isOneToOne: false
            referencedRelation: "route_names"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      approve_user: {
        Args: {
          p_role: Database["public"]["Enums"]["user_role"]
          p_workspace_id: string
          target_id: string
        }
        Returns: undefined
      }
      can_access_workspace: { Args: { wid: string }; Returns: boolean }
      create_relief_route: {
        Args: { p_code: string; p_stops: Json }
        Returns: string
      }
      current_role: {
        Args: never
        Returns: Database["public"]["Enums"]["user_role"]
      }
      current_status: {
        Args: never
        Returns: Database["public"]["Enums"]["user_status"]
      }
      decide_swap: {
        Args: { p_approve: boolean; p_request_id: string }
        Returns: undefined
      }
      delete_car: {
        Args: { p_car_id: string; p_force?: boolean }
        Returns: undefined
      }
      delete_member: {
        Args: { p_force?: boolean; target_id: string }
        Returns: undefined
      }
      delete_workspace_rate: { Args: { p_id: string }; Returns: undefined }
      discard_empty_inspection: { Args: { p_id: string }; Returns: boolean }
      follow_shift_to_car: { Args: { p_car_id: string }; Returns: Json }
      dissolve_relief_route: {
        Args: { p_route_id: string }
        Returns: undefined
      }
      is_active: { Args: never; Returns: boolean }
      is_admin: { Args: never; Returns: boolean }
      is_manager_or_admin: { Args: never; Returns: boolean }
      member_data_summary: { Args: { target_id: string }; Returns: Json }
      merge_alza_box_duplicates: { Args: never; Returns: number }
      partner_decide_swap: {
        Args: { p_accept: boolean; p_request_id: string }
        Returns: undefined
      }
      push_inspection_reminder: { Args: { p_id: string }; Returns: undefined }
      log_week_copy: {
        Args: { p_count: number; p_from_week: string; p_to_week: string; p_workspace_id: string }
        Returns: undefined
      }
      rename_member: {
        Args: { p_full_name: string; target_id: string }
        Returns: undefined
      }
      replace_route_stops: {
        Args: {
          p_back_km?: number
          p_plan_km?: number
          p_planned_end?: string
          p_planned_start?: string
          p_route_id: string
          p_source?: string
          p_stops: Json
        }
        Returns: undefined
      }
      resolve_member_contacts: {
        Args: { ids: string[] }
        Returns: {
          full_name: string
          id: string
          phone: string
        }[]
      }
      resolve_member_names: {
        Args: { ids: string[] }
        Returns: {
          full_name: string
          id: string
        }[]
      }
      set_user_pay: {
        Args: {
          p_pay_amount: number
          p_pay_type: Database["public"]["Enums"]["pay_type"]
          target_id: string
        }
        Returns: undefined
      }
      set_user_role: {
        Args: {
          p_role: Database["public"]["Enums"]["user_role"]
          target_id: string
        }
        Returns: undefined
      }
      setoff_alarms_dismiss: { Args: never; Returns: number }
      setoff_alarms_seen: { Args: never; Returns: number }
      set_user_status: {
        Args: {
          p_status: Database["public"]["Enums"]["user_status"]
          target_id: string
        }
        Returns: undefined
      }
      set_workspace_arrival_group: {
        Args: { p_link: string; p_name?: string; p_workspace_id: string }
        Returns: undefined
      }
      set_workspace_geofence: {
        Args: {
          p_lat: number
          p_lng: number
          p_radius_m: number
          p_workspace_id: string
        }
        Returns: undefined
      }
      set_workspace_rate_from: {
        Args: {
          p_box_rate?: number
          p_box_round2_rate?: number
          p_box_trainee_rate?: number
          p_driver_rate: number
          p_loader_rate: number
          p_trainee_rate?: number
          p_valid_from: string
          p_workspace_id: string
          p_xl_bonus_amount?: number
          p_xl_bonus_over?: number
        }
        Returns: undefined
      }
      take_over_route: {
        Args: { p_reason?: string; p_round: number; p_route_id: string }
        Returns: Json
      }
      takeover_candidates: { Args: never; Returns: Json }
      route_question: { Args: never; Returns: Json }
      car_sims_for_manager: {
        Args: { p_workspace: string }
        Returns: {
          car_id: string | null
          iccid: string | null
          id: string
          label: string | null
          manager_fields: string[]
          phone: string | null
          pin: string | null
          pin2: string | null
          puk: string | null
          puk2: string | null
        }[]
      }
      claim_route: { Args: { p_route_id: string | null }; Returns: Json }
      storage_workspace_ok: { Args: { objname: string }; Returns: boolean }
      tick_inspection_reminders: { Args: never; Returns: undefined }
      tick_photo_missing_alerts: { Args: never; Returns: undefined }
      trainee_scheduled: {
        Args: { p_car_id: string; p_date: string }
        Returns: boolean
      }
      user_workspace_ids: { Args: never; Returns: string[] }
      workspace_leaders: { Args: { p_ws: string }; Returns: string[] }
    }
    Enums: {
      adjustment_type: "advance" | "deduction"
      box_sheet_status: "draft" | "submitted"
      car_issue_status: "open" | "in_progress" | "resolved"
      evidence_category: "dirt" | "damage" | "cigarette_burn" | "other"
      inspection_reason: "day9" | "driver_change" | "manual"
      inspection_view: "front" | "rear" | "left" | "right" | "interior"
      pay_type: "daily" | "monthly"
      status_kind: "arrived" | "departed" | "done" | "issue" | "set_off" | "settled"
      swap_status: "pending" | "approved" | "rejected"
      user_role: "driver" | "loader" | "manager" | "admin" | "crew"
      user_status: "pending" | "active" | "disabled" | "invited"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      adjustment_type: ["advance", "deduction"],
      box_sheet_status: ["draft", "submitted"],
      car_issue_status: ["open", "in_progress", "resolved"],
      evidence_category: ["dirt", "damage", "cigarette_burn", "other"],
      inspection_reason: ["day9", "driver_change", "manual"],
      inspection_view: ["front", "rear", "left", "right", "interior"],
      pay_type: ["daily", "monthly"],
      status_kind: ["arrived", "departed", "done", "issue", "set_off", "settled"],
      swap_status: ["pending", "approved", "rejected"],
      user_role: ["driver", "loader", "manager", "admin", "crew"],
      user_status: ["pending", "active", "disabled", "invited"],
    },
  },
} as const
