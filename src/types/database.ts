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
        ward: string; tin: string; vrn: string | null; license_no: string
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
      tax_configurations: Table<{
        id: string; tax_type: string; jurisdiction_id: string | null; rate: number
        effective_from: string; effective_to: string | null; legal_source: string
        verified: boolean; created_by: string; created_at: string; updated_at: string
      }>
      monthly_lodge_summaries: Table<{
        id: string; lodge_id: string; period: string; rooms: number
        booked_turnover: number; collected: number; refunded: number; expenses: number
        occupied_nights: number; declared_turnover: number | null
        generated_at: string; created_at: string; updated_at: string
      }>
      guests: Table<{
        id: string; lodge_id: string; full_name: string; phone: string | null
        id_type: string; id_number: string; residence: string | null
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
      returns: Table<{
        id: string; lodge_id: string; period: string; declared_turnover: number
        status: string; submitted_at: string | null
        review_notes: string | null; reviewed_at: string | null; reviewed_by: string | null
      }>
      statutory_rates: Table<{
        id: string; council: string; rate: number; effective_from: string
        effective_to: string | null; legal_source: string | null; verified: boolean
      }>
      inspections: Table<{
        id: string; lodge_id: string; officer: string; notes: string; created_at: string
        updated_at: string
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
      municipal_levy_assessments: Table<{
        id: string; lodge_id: string; period_start: string; declared_turnover: number
        applied_rate: number; calculated_amount: number; legal_source: string; status: string
        created_by: string; request_id: string; created_at: string
      }>
      municipal_levy_collections: Table<{
        id: string; lodge_id: string; assessment_id: string; amount: number
        reference: string; status: string; recorded_by: string; request_id: string; created_at: string
      }>
      compliance_records: Table<{
        id: string; lodge_id: string; record_type: string; period_start: string | null
        period_end: string | null; status: string; reference: string | null
        created_by: string | null; created_at: string; updated_at: string
      }>
      audit_notices: Table<{
        id: string; lodge_id: string; issuing_officer: string; notice_type: string
        reference: string; reason_code: string; status: string
        created_at: string; updated_at: string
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
      government_institutions: Table<{
        id: string; name: string; institution_type: string; verified: boolean; active: boolean
        verified_by: string | null; verified_at: string | null; created_at: string
      }>
      government_officer_assignments: Table<{
        id: string; user_id: string; institution_id: string; jurisdiction_id: string
        employee_number: string; job_title: string; active: boolean
        verified_by: string | null; verified_at: string | null; created_at: string
      }>
      tra_offices: Table<{
        id: string; name: string; region: string; district: string | null
        active: boolean; created_at: string
      }>
      tra_officer_assignments: Table<{
        id: string; user_id: string; office_id: string; jurisdiction_id: string | null
        employee_number: string; job_title: string; active: boolean
        verified_by: string | null; verified_at: string | null; created_at: string
      }>
      lodge_ownership: Table<{
        lodge_id: string; owner_user_id: string; status: string
        verified_by: string | null; verified_at: string | null; created_at: string
      }>
      lodge_memberships: Table<{
        lodge_id: string; user_id: string; membership_role: string; status: string
        assigned_by: string | null; created_at: string; updated_at: string
      }>
      permissions: Table<{ permission_key: string; description: string }>
      role_permissions: Table<{ role: Role; permission_key: string }>
      user_permissions: Table<{
        user_id: string; permission_key: string; granted_by: string; reason: string; created_at: string
      }>
      user_invitations: Table<{
        id: string; email: string; intended_role: Role; lodge_id: string | null; created_by: string
        auth_user_id: string | null; status: string; idempotency_key: string
        request_fingerprint: string; expires_at: string; accepted_at: string | null
        created_at: string
      }>
      owner_registration_applications: Table<{
        id: string; applicant_id: string; owner_name: string; email: string; phone: string
        lodge_name: string; region: string; district: string; council: string; ward: string
        street: string | null; tin: string; license_no: string; status: string
        submitted_at: string | null; reviewed_by: string | null; reviewed_at: string | null
        review_reason: string | null; created_at: string; updated_at: string
      }>
      business_verification_documents: Table<{
        id: string; application_id: string; applicant_id: string; document_kind: string
        bucket_id: string; object_name: string; verification_status: string
        verified_by: string | null; verified_at: string | null; created_at: string
      }>
      approval_history: Table<{
        id: number; application_id: string; actor_id: string; old_status: string | null
        new_status: string; reason: string; created_at: string
      }>
      account_suspension_history: Table<{
        id: number; user_id: string; actor_id: string; old_status: string
        new_status: string; reason: string; created_at: string
      }>
      application_settings: Table<{
        setting_key: string; setting_value: Json; updated_by: string | null; updated_at: string
      }>
      feature_flags: Table<{
        flag_key: string; enabled: boolean; description: string
        updated_by: string | null; updated_at: string
      }>
      platform_announcements: Table<{
        id: string; title: string; body: string; audience: string; active: boolean
        starts_at: string; ends_at: string | null; created_by: string; created_at: string
      }>
      notification_templates: Table<{
        template_key: string; subject: string; body: string
        updated_by: string | null; updated_at: string
      }>
      system_health_events: Table<{
        id: number; component: string; component_name: string; status: string
        details: Json; checked_at: string
      }>
      administrative_audit_logs: Table<{
        id: number; actor_id: string; action: string; target_type: string
        target_id: string | null; reason: string; details: Json; created_at: string
      }>
      system_admin_grant_requests: Table<{
        id: string; target_user_id: string; requested_by: string; approved_by: string | null
        reason: string; status: string; created_at: string; reviewed_at: string | null
      }>
    }
    Views: Record<string, never>
    Functions: {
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
      submit_return: {
        Args: { p_lodge: string; p_period: string; p_turnover: number }
        Returns: string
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
      calculate_municipal_levy: {
        Args: { p_lodge: string; p_period: string; p_turnover: number }
        Returns: { applied_rate: number; calculated_amount: number; legal_source: string }[]
      }
      create_inspection: { Args: { p_lodge: string; p_notes: string }; Returns: string }
      create_audit_notice: {
        Args: { p_lodge: string; p_notice_type: string; p_reference: string; p_reason_code: string }
        Returns: string
      }
      mark_notification_read: { Args: { p_notification: string }; Returns: undefined }
      bootstrap_system_admin: {
        Args: { p_user_id: string; p_email: string; p_full_name: string }
        Returns: string
      }
      assert_admin_mfa: { Args: Record<string, never>; Returns: boolean }
      assert_lodge_owner: { Args: { p_lodge: string }; Returns: boolean }
      submit_owner_application: {
        Args: {
          p_owner_name: string; p_phone: string; p_lodge_name: string
          p_region: string; p_district: string; p_council: string; p_ward: string
          p_street: string | null; p_tin: string; p_license_no: string; p_request: string
        }
        Returns: string
      }
      register_business_document: {
        Args: {
          p_application: string; p_document_kind: string; p_object_name: string; p_request: string
        }
        Returns: string
      }
      admin_review_business_document: {
        Args: { p_document_id: string; p_status: string; p_reason: string }
        Returns: undefined
      }
      consume_owner_registration_limit: {
        Args: { p_email_hash: string; p_network_hash: string }
        Returns: boolean
      }
      admin_create_jurisdiction: {
        Args: { p_parent: string | null; p_level: string; p_name: string; p_code: string | null; p_reason: string }
        Returns: string
      }
      admin_set_jurisdiction_active: {
        Args: { p_jurisdiction: string; p_active: boolean; p_reason: string }
        Returns: undefined
      }
      admin_assign_lodge_jurisdiction: {
        Args: { p_lodge: string; p_jurisdiction: string; p_reason: string }
        Returns: undefined
      }
      admin_create_government_institution_scoped: {
        Args: { p_name: string; p_type: string; p_reason: string; p_jurisdiction: string }
        Returns: string
      }
      admin_create_government_institution: {
        Args: { p_name: string; p_type: string; p_reason: string }
        Returns: string
      }
      admin_verify_government_institution: {
        Args: { p_institution: string; p_verified: boolean; p_active: boolean; p_reason: string }
        Returns: undefined
      }
      admin_create_tra_office: {
        Args: { p_name: string; p_region: string; p_district: string | null; p_reason: string }
        Returns: string
      }
      admin_set_tra_office_active: {
        Args: { p_office: string; p_active: boolean; p_reason: string }
        Returns: undefined
      }
      owner_set_staff_access: {
        Args: { p_lodge: string; p_user: string; p_active: boolean; p_reason: string }
        Returns: undefined
      }
      admin_dashboard: { Args: Record<string, never>; Returns: Json }
      admin_set_account_status: {
        Args: { p_user_id: string; p_status: string; p_reason: string }
        Returns: undefined
      }
      admin_register_lodge: {
        Args: { p_name: string; p_owner: string; p_region: string; p_district: string; p_council: string
          p_ward: string; p_street: string | null; p_tin: string; p_license_no: string; p_reason: string }
        Returns: string
      }
      admin_create_owner_lodge_application: {
        Args: { p_invitation: string; p_phone: string; p_lodge_name: string; p_region: string; p_district: string
          p_council: string; p_ward: string; p_street: string | null; p_tin: string; p_license_no: string; p_reason: string }
        Returns: string
      }
      admin_approve_lodge: {
        Args: { p_lodge: string; p_reason: string }
        Returns: string
      }
      review_owner_application: {
        Args: { p_application_id: string; p_decision: string; p_reason: string }
        Returns: string | null
      }
      update_application_setting: {
        Args: { p_key: string; p_value: Json; p_reason: string }
        Returns: undefined
      }
      update_feature_flag: {
        Args: { p_key: string; p_enabled: boolean; p_description: string; p_reason: string }
        Returns: undefined
      }
      create_platform_announcement: {
        Args: {
          p_title: string; p_body: string; p_audience: string
          p_starts_at: string | null; p_ends_at: string | null; p_reason: string
        }
        Returns: string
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
      update_inspection: {
        Args: { p_inspection: string; p_notes: string }
        Returns: undefined
      }
      register_lodge: {
        Args: {
          p_owner_name: string; p_phone: string; p_lodge_name: string
          p_region: string; p_district: string; p_council: string; p_ward: string
          p_street: string | null; p_tin: string; p_license_no: string; p_request: string
        }
        Returns: string
      }
      get_lodge_dashboard: { Args: { p_from: string; p_to: string }; Returns: Json }
      get_council_dashboard: { Args: { p_from: string; p_to: string }; Returns: Json }
      get_tra_dashboard: { Args: { p_from: string; p_to: string }; Returns: Json }
      get_registered_lodges: {
        Args: { p_search: string | null }
        Returns: {
          lodge_id: string; lodge_name: string; owner_name: string; region: string
          district: string; council: string; ward: string; tin: string
          vrn: string; license_no: string; lodge_status: string; rooms: number
        }[]
      }
      get_taxpayer_summary: { Args: { p_lodge: string }; Returns: Json }
      generate_taxpayer_report: {
        Args: { p_lodge: string; p_from: string; p_to: string }
        Returns: Json
      }
      generate_council_report: { Args: { p_from: string; p_to: string }; Returns: Json }
      get_compliance_summary: { Args: { p_lodge: string }; Returns: Json }
      reconcile_declared_turnover: {
        Args: { p_lodge: string; p_period: string }
        Returns: Json
      }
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
      record_levy_collection: {
        Args: { p_assessment: string; p_amount: number; p_reference: string; p_request: string }
        Returns: string
      }
      review_return: {
        Args: { p_return: string; p_decision: string; p_notes: string }
        Returns: undefined
      }
      admin_configure_tax_rate: {
        Args: {
          p_tax_type: string; p_jurisdiction_id: string | null; p_rate: number
          p_effective_from: string; p_effective_to: string | null
          p_legal_source: string; p_verified: boolean; p_reason: string
        }
        Returns: string
      }
      admin_grant_user_permission: {
        Args: { p_user_id: string; p_permission_key: string; p_reason: string }
        Returns: undefined
      }
      admin_revoke_user_permission: {
        Args: { p_user_id: string; p_permission_key: string; p_reason: string }
        Returns: undefined
      }
      check_in_multi_guest: {
        Args: {
          p_room: string; p_nights: number; p_guests: Json
          p_amount: number; p_method: string | null
          p_checkin_request: string; p_payment_request: string | null
        }
        Returns: { stay_id: string; payment_id: string | null }[]
      }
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
          id_type: string; id_number: string; stay_id: string | null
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
