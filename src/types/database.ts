import type { Role } from './index'

type Table<Row> = {
  Row: Row
  Insert: Partial<Row>
  Update: Partial<Row>
  Relationships: []
}

type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export interface Database {
  public: {
    Tables: {
      lodges: Table<{
        id: string; name: string; region: string; district: string; council: string
        ward: string; tin: string | null; vrn: string | null; license_no: string | null
        owner_name: string; phone: string | null; street: string | null
        status: string; jurisdiction_id: string | null
      }>
      profiles: Table<{
        user_id: string; role: Role; lodge_id: string | null
        council: string | null; ward: string | null; region: string | null
        account_status: string; email: string | null; email_verified: boolean
        full_name: string | null; phone: string | null; employee_number: string | null
        district: string | null; created_by: string | null; created_at: string; updated_at: string
      }>
      rooms: Table<{
        id: string; lodge_id: string; number: string; room_type: string
        rate: number; status: string; max_occupancy: number; additional_guest_charge: number
      }>
      room_categories: Table<{
        id: string; lodge_id: string; name: string; default_rate: number
        active: boolean; created_at: string; updated_at: string
        max_occupancy: number; additional_guest_charge: number
      }>
      monthly_lodge_summaries: Table<{
        id: string; lodge_id: string; period: string; rooms: number
        booked_turnover: number; collected: number; refunded: number; expenses: number
        occupied_nights: number; declared_turnover: number | null
        generated_at: string; created_at: string; updated_at: string
      }>
      guests: Table<{
        id: string; lodge_id: string; full_name: string; phone: string | null
        id_type: string | null; id_number: string | null; gender: string | null; residence: string | null
        nationality: string | null; purpose: string | null
        email: string | null; id_issuing_country: string | null
        residence_country: string | null; residence_region: string | null
        residence_district: string | null; residence_council: string | null
        residence_ward: string | null; guardian_contact: string | null
        relationship_to_primary: string | null; created_at: string
      }>
      stays: Table<{
        id: string; lodge_id: string; room_id: string; guest_id: string
        check_in: string; expected_out: string; check_out: string | null
        rate: number; nights: number; created_by: string | null; request_id: string
        overdue_flagged_at: string | null
        additional_guest_charge_total: number; guest_count_at_checkin: number
      }>
      payments: Table<{
        id: string; lodge_id: string; stay_id: string; amount: number
        method: string; received_at: string; received_by: string | null; request_id: string
      }>
      audit_logs: Table<{
        id: number; lodge_id: string; actor: string | null; action: string
        entity_id: string | null; created_at: string
      }>
      integration_events: Table<{
        id: string; lodge_id: string; provider: string; status: string; created_at: string
      }>
      staff_members: Table<{
        id: string; lodge_id: string; user_id: string; job_title: string; active: boolean
        created_at: string; updated_at: string
      }>
      reservations: Table<{
        id: string; lodge_id: string; room_id: string; check_in: string; expected_out: string
        rate: number; status: string; created_by: string; request_id: string
        created_at: string; updated_at: string
      }>
      reservation_contacts: Table<{
        reservation_id: string; lodge_id: string; guest_name: string; phone: string | null
        created_at: string
      }>
      stay_extensions: Table<{
        id: string; lodge_id: string; stay_id: string; previous_expected_out: string
        new_expected_out: string; added_nights: number; created_by: string
        request_id: string; created_at: string
      }>
      room_tasks: Table<{
        id: string; lodge_id: string; room_id: string; task_type: string; status: string
        description: string; created_by: string; assigned_to: string | null
        completed_at: string | null; request_id: string; created_at: string; updated_at: string
      }>
      payment_adjustments: Table<{
        id: string; lodge_id: string; payment_id: string; amount_delta: number
        reason_code: string; status: string; requested_by: string; reviewed_by: string | null
        request_id: string; created_at: string; reviewed_at: string | null
      }>
      refunds: Table<{
        id: string; lodge_id: string; payment_id: string; amount: number; reason: string
        status: string; requested_by: string; authorized_by: string | null; request_id: string
        created_at: string; updated_at: string; authorized_at: string | null
      }>
      receipts: Table<{
        id: string; lodge_id: string; payment_id: string; receipt_code: string; status: string
        created_by: string; request_id: string; created_at: string
        guest_name_snapshot: string | null; room_number_snapshot: string | null
        amount_snapshot: number | null; method_snapshot: string | null
        rate_snapshot: number | null; nights_snapshot: number | null
        check_in_snapshot: string | null; expected_out_snapshot: string | null
        total_paid_at_issuance: number | null; outstanding_at_issuance: number | null
        classification: string
      }>
      countries: Table<{
        iso_alpha2: string; name: string; calling_code: string | null; active: boolean
      }>
      stay_guests: Table<{
        id: string; lodge_id: string; stay_id: string; guest_id: string
        is_primary: boolean; relationship: string | null
        checked_in_at: string; checked_out_at: string | null
        created_by: string | null; request_id: string | null; created_at: string
      }>
      stay_transfers: Table<{
        id: string; lodge_id: string; stay_id: string; from_room_id: string
        to_room_id: string; rate_before: number; rate_after: number
        reason: string | null; created_by: string; request_id: string; created_at: string
      }>
      payment_attempts: Table<{
        request_id: string; lodge_id: string; stay_id: string; amount: number
        method: string | null; fingerprint: string; status: string
        payment_id: string | null; error: string | null; created_by: string | null
        created_at: string; settled_at: string | null
      }>
      staff_shifts: Table<{
        id: string; lodge_id: string; user_id: string; opened_at: string; closed_at: string | null
        opening_cash: number; expected_cash: number | null; counted_cash: number | null
        difference: number | null; request_id: string; created_at: string; updated_at: string
      }>
      expenses: Table<{
        id: string; lodge_id: string; amount: number; category: string; description: string
        incurred_on: string; created_by: string; request_id: string; created_at: string
      }>
      revenue_ledger: Table<{
        id: number; lodge_id: string; entry_type: string; source_id: string
        amount: number; recorded_at: string
      }>
      notifications: Table<{
        id: string; user_id: string; lodge_id: string | null; title: string
        body: string; read_at: string | null; created_at: string; updated_at: string
      }>
      lodge_documents: Table<{
        id: string; lodge_id: string; bucket_id: string; object_name: string
        document_kind: string; uploaded_by: string; created_at: string
      }>
      geographic_jurisdictions: Table<{
        id: string; parent_id: string | null; level: string; name: string; code: string | null
        active: boolean; created_at: string
      }>
      lodge_ownership: Table<{
        lodge_id: string; owner_user_id: string; status: string
        verified_by: string | null; verified_at: string | null; created_at: string
      }>
      lodge_memberships: Table<{
        lodge_id: string; user_id: string; membership_role: string; status: string
        assigned_by: string | null; created_at: string; updated_at: string
      }>
    }
    Views: Record<string, never>
    Functions: {
      reception_guest_inbox_v3: { Args: { p_lodge: string; p_limit: number }; Returns: Json }
      owner_update_my_profile: { Args: { p_name: string; p_phone: string | null }; Returns: undefined }
      owner_period_report: { Args: { p_lodge: string | null; p_from: string; p_to: string }; Returns: Json }
      owner_update_lodge_details: { Args: { p_lodge: string; p_name: string; p_owner_name: string; p_phone: string | null; p_street: string | null }; Returns: undefined }
      owner_archive_lodge: { Args: { p_lodge: string }; Returns: undefined }
      owner_stay_ledger_v3: { Args: { p_lodge: string; p_archived: boolean; p_limit: number }; Returns: { stay_id: string; room: string; guest_name: string; guest_reference: string | null; check_in: string; check_out: string | null; booked: number; paid: number; report_count: number; latest_report: string | null }[] }
      owner_set_stay_archived: { Args: { p_lodge: string; p_stay: string; p_archived: boolean }; Returns: undefined }
      owner_report_guest: { Args: { p_lodge: string; p_stay: string; p_reason: string; p_request: string }; Returns: undefined }
      guest_access_settings: { Args: { p_lodge: string }; Returns: Json }
      set_guest_payment_instructions: { Args: { p_lodge: string; p_instructions: string }; Returns: undefined }
      set_guest_access: { Args: { p_lodge: string; p_enabled: boolean }; Returns: undefined }
      guest_find_stay_lodge: { Args: { p_code: string }; Returns: string }
      guest_lodge_catalog: { Args: { p_lodge: string; p_nights: number }; Returns: Json }
      guest_location_options: { Args: { p_parent: string | null; p_level: string }; Returns: { id: string; name: string }[] }
      guest_submit_checkin: { Args: { p_lodge: string; p_code: string; p_room: string; p_nights: number; p_rate: number; p_details: Json }; Returns: string }
      guest_stay_status: { Args: { p_lodge: string; p_code: string }; Returns: Json }
      guest_claim_payment: { Args: { p_lodge: string; p_code: string; p_client_request: string; p_amount: number; p_method: string; p_reference: string | null; p_checkout: boolean }; Returns: string }
      guest_request_checkout: { Args: { p_lodge: string; p_code: string }; Returns: undefined }
      reception_guest_queue: { Args: { p_lodge: string }; Returns: Json }
      reception_review_guest_checkin: { Args: { p_request: string; p_approve: boolean }; Returns: undefined }
      reception_review_guest_payment: { Args: { p_claim: string; p_approve: boolean }; Returns: undefined }
      reception_approve_guest_checkout: { Args: { p_request: string }; Returns: undefined }

      initialize_owner_profile: { Args: Record<string, never>; Returns: string }
      owner_setup_lodge: { Args: { p_name: string; p_owner_name: string; p_phone: string; p_ward: string; p_street: string | null }; Returns: string }
      owner_stay_ledger_v2: { Args: { p_lodge: string; p_limit: number }; Returns: { stay_id: string; room: string; guest_name: string; guest_reference: string | null; check_in: string; check_out: string | null; booked: number; paid: number }[] }
      owner_stay_ledger: { Args: { p_lodge: string; p_limit: number }; Returns: { stay_id: string; room: string; check_in: string; check_out: string | null; booked: number; paid: number }[] }
      owner_staff_directory: { Args: { p_lodge: string }; Returns: { id: string; user_id: string; full_name: string | null; email: string | null; job_title: string; active: boolean }[] }
      owner_staff_directory_v2: { Args: { p_lodge: string }; Returns: { id: string; user_id: string; full_name: string | null; email: string | null; job_title: string; active: boolean; phone: string | null; id_type: string | null; id_reference: string | null }[] }
      owner_staff_directory_v3: { Args: { p_lodge: string }; Returns: { id: string; user_id: string; full_name: string | null; email: string | null; job_title: string; active: boolean; phone: string | null; id_type: string | null; id_reference: string | null; employee_number: string | null }[] }
      owner_staff_directory_v4: { Args: { p_lodge: string }; Returns: { id: string; user_id: string; full_name: string | null; login_id: string; job_title: string; active: boolean; phone: string | null; id_type: string | null; id_reference: string | null; employee_number: string | null }[] }
      owner_staff_directory_v5: { Args: { p_lodge: string }; Returns: { id: string; user_id: string; full_name: string | null; login_id: string; job_title: string; active: boolean; phone: string | null; id_type: string | null; id_reference: string | null; employee_number: string | null; login_email: string | null }[] }
      my_portal_login_id: { Args: Record<string, never>; Returns: string | null }
      owner_create_lodge: { Args: { p_name: string; p_owner_name: string; p_phone: string; p_ward: string; p_street: string | null; p_request: string }; Returns: string }
      owner_select_lodge: { Args: { p_lodge: string }; Returns: undefined }
      owner_transfer_receptionist: { Args: { p_from: string; p_to: string; p_user: string }; Returns: undefined }
      open_staff_shift_v2: { Args: { p_lodge: string; p_opening_cash: number; p_request: string }; Returns: string }
      guest_find_stay_lodge_v2: { Args: { p_reference: string; p_code: string }; Returns: string }
      guest_stay_status_v2: { Args: { p_lodge: string; p_code: string }; Returns: Json }
      guest_submit_checkin_v2: { Args: { p_lodge: string; p_code: string; p_room: string; p_nights: number; p_rate: number; p_details: Json }; Returns: string }
      reception_guest_queue_v2: { Args: { p_lodge: string }; Returns: Json }
      owner_update_staff_details: { Args: { p_lodge: string; p_user: string; p_full_name: string; p_phone: string; p_job_title: string; p_employee_number: string; p_id_type: string; p_id_number: string }; Returns: undefined }
      owner_delete_staff: { Args: { p_lodge: string; p_user: string }; Returns: undefined }

      check_in: {
        Args: {
          p_room: string; p_name: string; p_phone: string; p_id_type: string
          p_id_number: string; p_residence: string; p_nationality: string
          p_purpose: string; p_nights: number; p_request: string
        }
        Returns: string
      }
      check_in_with_payment: {
        Args: {
          p_room: string; p_name: string; p_phone: string | null; p_id_type: string
          p_id_number: string; p_residence: string | null; p_nationality: string | null
          p_purpose: string | null; p_nights: number; p_checkin_request: string
          p_amount: number; p_method: string | null; p_payment_request: string | null
        }
        Returns: { stay_id: string; payment_id: string | null }[]
      }
      create_reservation: {
        Args: {
          p_room: string; p_guest_name: string; p_guest_phone: string | null
          p_check_in: string; p_expected_out: string; p_request: string
        }
        Returns: string
      }
      cancel_reservation: { Args: { p_reservation: string }; Returns: undefined }
      extend_stay: {
        Args: { p_stay: string; p_new_expected_out: string; p_request: string }
        Returns: string
      }
      record_payment: {
        Args: { p_stay: string; p_amount: number; p_method: string; p_request: string }
        Returns: string
      }
      check_out: { Args: { p_stay: string }; Returns: undefined }
      mark_clean: { Args: { p_room: string }; Returns: undefined }
      dashboard: {
        Args: { p_from: string; p_to: string }
        Returns: {
          lodge_id: string; lodge_name: string; rooms: number; occupied: number
          booked_turnover: number; cash_collected: number; booked_nights: number
        }[]
      }
      request_refund: {
        Args: { p_payment: string; p_amount: number; p_reason: string; p_request: string }
        Returns: string
      }
      authorize_refund: { Args: { p_refund: string }; Returns: undefined }
      create_internal_receipt: {
        Args: { p_payment: string; p_request: string }
        Returns: string
      }
      open_staff_shift: { Args: { p_opening_cash: number; p_request: string }; Returns: string }
      close_staff_shift: {
        Args: { p_shift: string; p_counted_cash: number }
        Returns: { shift_id: string; expected_cash: number; counted_cash: number; difference: number }[]
      }
      record_expense: {
        Args: {
          p_amount: number; p_category: string; p_description: string
          p_incurred_on: string; p_request: string
        }
        Returns: string
      }
      mark_notification_read: { Args: { p_notification: string }; Returns: undefined }
      assert_lodge_owner: { Args: { p_lodge: string }; Returns: boolean }
      consume_owner_registration_limit: {
        Args: { p_email_hash: string; p_network_hash: string }
        Returns: boolean
      }
      owner_set_staff_access: {
        Args: { p_lodge: string; p_user: string; p_active: boolean; p_reason: string }
        Returns: undefined
      }
      create_room: {
        Args: {
          p_lodge: string; p_number: string; p_room_type: string
          p_rate: number; p_request: string
        }
        Returns: string
      }
      update_room: {
        Args: { p_room: string; p_number: string; p_room_type: string; p_rate: number }
        Returns: undefined
      }
      update_room_status: { Args: { p_room: string; p_status: string }; Returns: undefined }
      update_reservation: {
        Args: {
          p_reservation: string; p_guest_name: string; p_guest_phone: string | null
          p_check_in: string; p_expected_out: string
        }
        Returns: undefined
      }
      update_lodge: {
        Args: { p_lodge: string; p_name: string; p_phone: string | null; p_street: string | null }
        Returns: undefined
      }
      assign_staff: {
        Args: { p_lodge: string; p_user: string; p_job_title: string; p_reason: string }
        Returns: undefined
      }
      suspend_staff: {
        Args: { p_lodge: string; p_user: string; p_reason: string }
        Returns: undefined
      }
      record_partial_payment: {
        Args: { p_stay: string; p_amount: number; p_method: string; p_request: string }
        Returns: string
      }
      adjust_payment: {
        Args: { p_payment: string; p_amount_delta: number; p_reason_code: string; p_request: string }
        Returns: string
      }
      review_payment_adjustment: {
        Args: { p_adjustment: string; p_approve: boolean; p_reason: string }
        Returns: undefined
      }
      get_lodge_dashboard: { Args: { p_from: string; p_to: string }; Returns: Json }
      reconcile_payments: {
        Args: { p_lodge: string; p_from: string; p_to: string }
        Returns: Json
      }
      calculate_daily_revenue: { Args: { p_lodge: string; p_date: string }; Returns: Json }
      calculate_monthly_revenue: { Args: { p_lodge: string; p_period: string }; Returns: Json }
      calculate_occupancy: {
        Args: { p_lodge: string; p_from: string; p_to: string }
        Returns: Json
      }
      calculate_outstanding_balance: { Args: { p_stay: string }; Returns: number }
      check_in_multi_guest: {
        Args: {
          p_room: string; p_nights: number; p_guests: Json
          p_amount: number; p_method: string | null
          p_checkin_request: string; p_payment_request: string | null
        }
        Returns: { stay_id: string; payment_id: string | null }[]
      }
      check_in_multi_guest_v2: { Args: { p_room: string; p_nights: number; p_guests: Json; p_amount: number; p_method: string | null; p_checkin_request: string; p_payment_request: string | null; p_guest_code: string }; Returns: { stay_id: string; payment_id: string | null; guest_reference: string }[] }
      add_guest_to_stay: { Args: { p_stay: string; p_guest: Json; p_request: string }; Returns: string }
      checkout_guest: { Args: { p_stay_guest: string }; Returns: undefined }
      reassign_primary_guest: { Args: { p_stay: string; p_new_guest_id: string }; Returns: undefined }
      transfer_room: {
        Args: { p_stay: string; p_to_room: string; p_new_rate: number | null; p_reason: string | null; p_request: string }
        Returns: string
      }
      reject_refund: { Args: { p_refund: string; p_reason: string }; Returns: undefined }
      settle_refund: { Args: { p_refund: string; p_request: string }; Returns: undefined }
      recover_payment: {
        Args: { p_request: string }
        Returns: { request_id: string; status: string; payment_id: string | null; amount: number; method: string | null; stay_id: string }[]
      }
      recover_receipt: { Args: { p_payment: string; p_request: string }; Returns: string }
      configure_room_capacity: {
        Args: { p_room: string; p_max_occupancy: number; p_additional_guest_charge: number }
        Returns: undefined
      }
      get_reception_dashboard: { Args: Record<string, never>; Returns: Json }
      search_guests: {
        Args: { p_query: string | null; p_filters: Json; p_limit: number; p_offset: number }
        Returns: {
          id: string; lodge_id: string; full_name: string; phone: string | null
          citizenship: string | null; residence_country: string | null
          id_type: string | null; id_number: string | null; stay_id: string | null
          room_number: string | null; is_primary: boolean; is_active: boolean; created_at: string
        }[]
      }
      get_stay_guests: { Args: { p_stay: string }; Returns: Json }
      get_payment_history: { Args: { p_stay: string }; Returns: Json }
      get_receipt_detail: { Args: { p_receipt: string }; Returns: Json }
      get_payment_collection: { Args: { p_limit: number; p_offset: number }; Returns: Json }
    }
    Enums: { portal_role: Role }
    CompositeTypes: Record<string, never>
  }
}
