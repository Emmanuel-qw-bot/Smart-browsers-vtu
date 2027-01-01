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
    PostgrestVersion: "14.18"
  }
  public: {
    Tables: {
      airtime_cash_requests: {
        Row: {
          admin_note: string | null
          amount_naira: number
          bank_account_name: string | null
          bank_account_number: string | null
          bank_details_confirmed: boolean
          bank_name: string | null
          created_at: string
          fee_percent: number
          id: string
          network: string
          payout_method: string
          payout_naira: number
          sender_phone: string
          status: string
          updated_at: string
          user_id: string
          wallet_transaction_id: string | null
        }
        ComputedFields: never
        Insert: {
          admin_note?: string | null
          amount_naira: number
          bank_account_name?: string | null
          bank_account_number?: string | null
          bank_details_confirmed?: boolean
          bank_name?: string | null
          created_at?: string
          fee_percent: number
          id?: string
          network: string
          payout_method: string
          payout_naira: number
          sender_phone: string
          status?: string
          updated_at?: string
          user_id: string
          wallet_transaction_id?: string | null
        }
        Update: {
          admin_note?: string | null
          amount_naira?: number
          bank_account_name?: string | null
          bank_account_number?: string | null
          bank_details_confirmed?: boolean
          bank_name?: string | null
          created_at?: string
          fee_percent?: number
          id?: string
          network?: string
          payout_method?: string
          payout_naira?: number
          sender_phone?: string
          status?: string
          updated_at?: string
          user_id?: string
          wallet_transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "airtime_cash_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      airtime_cash_settings: {
        Row: {
          enabled: boolean
          fee_percent: number
          id: boolean
          maximum_amount_naira: number
          minimum_amount_naira: number
          receiving_network: string
          receiving_number: string
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          fee_percent?: number
          id?: boolean
          maximum_amount_naira?: number
          minimum_amount_naira?: number
          receiving_network?: string
          receiving_number?: string
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          fee_percent?: number
          id?: boolean
          maximum_amount_naira?: number
          minimum_amount_naira?: number
          receiving_network?: string
          receiving_number?: string
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "airtime_cash_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      bigisub_airtime_pending: {
        Row: {
          amount_naira: number
          created_at: string
          last_checked_at: string | null
          network_name: string
          phone: string
          provider_message: string | null
          provider_reference: string | null
          provider_transaction_id: string | null
          reference: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_naira: number
          created_at?: string
          last_checked_at?: string | null
          network_name: string
          phone: string
          provider_message?: string | null
          provider_reference?: string | null
          provider_transaction_id?: string | null
          reference: string
          status?: string
          user_id: string
        }
        Update: {
          amount_naira?: number
          created_at?: string
          last_checked_at?: string | null
          network_name?: string
          phone?: string
          provider_message?: string | null
          provider_reference?: string | null
          provider_transaction_id?: string | null
          reference?: string
          status?: string
          user_id?: string
        }
        Relationships: []
      }
      customer_activity: {
        Row: {
          last_seen: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          last_seen?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          last_seen?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_activity_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_virtual_accounts: {
        Row: {
          account_name: string
          account_number: string
          bank_code: string | null
          bank_name: string
          created_at: string
          provider: string
          provider_customer_id: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_name: string
          account_number: string
          bank_code?: string | null
          bank_name: string
          created_at?: string
          provider?: string
          provider_customer_id?: string | null
          user_id: string
        }
        Update: {
          account_name?: string
          account_number?: string
          bank_code?: string | null
          bank_name?: string
          created_at?: string
          provider?: string
          provider_customer_id?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_virtual_accounts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      data_campaign_plans: {
        Row: {
          campaign_id: string
          created_at: string
          id: string
          normal_price_kobo: number
          plan_name: string
          plan_size_mb: number
          product_id: string | null
          promo_price_kobo: number
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          created_at?: string
          id?: string
          normal_price_kobo: number
          plan_name: string
          plan_size_mb: number
          product_id?: string | null
          promo_price_kobo: number
          sort_order: number
          updated_at?: string
        }
        Update: {
          campaign_id?: string
          created_at?: string
          id?: string
          normal_price_kobo?: number
          plan_name?: string
          plan_size_mb?: number
          product_id?: string | null
          promo_price_kobo?: number
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "data_campaign_plans_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "data_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "data_campaign_plans_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "vtu_products"
            referencedColumns: ["id"]
          },
        ]
      }
      data_campaign_purchases: {
        Row: {
          amount_kobo: number
          campaign_id: string | null
          campaign_plan_id: string | null
          created_at: string
          data_plan_id: number
          id: string
          network_id: number
          network_name: string
          phone: string
          plan_name: string
          plan_size_mb: number
          product_id: string
          provider_adapter: string
          provider_id: string
          provider_message: string | null
          provider_reference: string | null
          reference: string
          request_id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_kobo: number
          campaign_id?: string | null
          campaign_plan_id?: string | null
          created_at?: string
          data_plan_id: number
          id?: string
          network_id: number
          network_name: string
          phone: string
          plan_name: string
          plan_size_mb: number
          product_id: string
          provider_adapter: string
          provider_id: string
          provider_message?: string | null
          provider_reference?: string | null
          reference: string
          request_id: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_kobo?: number
          campaign_id?: string | null
          campaign_plan_id?: string | null
          created_at?: string
          data_plan_id?: number
          id?: string
          network_id?: number
          network_name?: string
          phone?: string
          plan_name?: string
          plan_size_mb?: number
          product_id?: string
          provider_adapter?: string
          provider_id?: string
          provider_message?: string | null
          provider_reference?: string | null
          reference?: string
          request_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "data_campaign_purchases_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "data_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "data_campaign_purchases_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "vtu_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "data_campaign_purchases_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "vtu_providers"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "data_campaign_purchases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      data_campaigns: {
        Row: {
          claimed_slots: number
          created_at: string
          ends_at: string
          id: string
          is_active: boolean
          network_name: string
          normal_price_kobo: number
          plan_name: string
          plan_size_mb: number
          promo_price_kobo: number
          provider_id: string | null
          starts_at: string
          total_slots: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          claimed_slots?: number
          created_at?: string
          ends_at?: string
          id?: string
          is_active?: boolean
          network_name?: string
          normal_price_kobo?: number
          plan_name?: string
          plan_size_mb?: number
          promo_price_kobo?: number
          provider_id?: string | null
          starts_at?: string
          total_slots?: number
          updated_at?: string
        }
        Update: {
          claimed_slots?: number
          created_at?: string
          ends_at?: string
          id?: string
          is_active?: boolean
          network_name?: string
          normal_price_kobo?: number
          plan_name?: string
          plan_size_mb?: number
          promo_price_kobo?: number
          provider_id?: string | null
          starts_at?: string
          total_slots?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "data_campaigns_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "vtu_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      data_drop_campaigns: {
        Row: {
          claimed_count: number
          code: string
          created_at: string
          creator_id: string
          expires_at: string | null
          funded_at: string | null
          funding_reference: string | null
          id: string
          max_claims: number
          network: string
          per_claim_mb: number
          product_id: string | null
          remaining_slots: number | null
          status: string
          title: string
          total_charge_kobo: number | null
          total_mb: number
          unit_price_kobo: number | null
        }
        ComputedFields: never
        Insert: {
          claimed_count?: number
          code: string
          created_at?: string
          creator_id: string
          expires_at?: string | null
          funded_at?: string | null
          funding_reference?: string | null
          id?: string
          max_claims: number
          network: string
          per_claim_mb: number
          product_id?: string | null
          remaining_slots?: number | null
          status?: string
          title?: string
          total_charge_kobo?: number | null
          total_mb: number
          unit_price_kobo?: number | null
        }
        Update: {
          claimed_count?: number
          code?: string
          created_at?: string
          creator_id?: string
          expires_at?: string | null
          funded_at?: string | null
          funding_reference?: string | null
          id?: string
          max_claims?: number
          network?: string
          per_claim_mb?: number
          product_id?: string | null
          remaining_slots?: number | null
          status?: string
          title?: string
          total_charge_kobo?: number | null
          total_mb?: number
          unit_price_kobo?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "data_drop_campaigns_creator_id_fkey"
            columns: ["creator_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "data_drop_campaigns_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "vtu_products"
            referencedColumns: ["id"]
          },
        ]
      }
      data_drop_reservations: {
        Row: {
          campaign_id: string
          claimed_at: string | null
          expires_at: string
          id: string
          phone: string | null
          reservation_token: string
          reserved_at: string
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_id: string
          claimed_at?: string | null
          expires_at?: string
          id?: string
          phone?: string | null
          reservation_token: string
          reserved_at?: string
          status?: string
          user_id?: string | null
        }
        Update: {
          campaign_id?: string
          claimed_at?: string | null
          expires_at?: string
          id?: string
          phone?: string | null
          reservation_token?: string
          reserved_at?: string
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "data_drop_reservations_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "data_drop_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "data_drop_reservations_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      feature_availability_settings: {
        Row: {
          id: boolean
          mini_shop_countdown_until: string | null
          mini_shop_disabled_message: string
          mini_shop_enabled: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: boolean
          mini_shop_countdown_until?: string | null
          mini_shop_disabled_message?: string
          mini_shop_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          id?: boolean
          mini_shop_countdown_until?: string | null
          mini_shop_disabled_message?: string
          mini_shop_enabled?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "feature_availability_settings_updated_by_fkey"
            columns: ["updated_by"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      homepage_slides: {
        Row: {
          created_at: string
          id: string
          position: number
          storage_path: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          position?: number
          storage_path: string
        }
        Update: {
          created_at?: string
          id?: string
          position?: number
          storage_path?: string
        }
        Relationships: []
      }
      payment_gateway_deposits: {
        Row: {
          account_number: string
          amount_paid_kobo: number
          created_at: string
          credited_kobo: number
          id: string
          provider: string
          provider_transaction_id: string
          status: string
          user_id: string | null
          wallet_transaction_id: string | null
        }
        ComputedFields: never
        Insert: {
          account_number: string
          amount_paid_kobo: number
          created_at?: string
          credited_kobo: number
          id?: string
          provider?: string
          provider_transaction_id: string
          status: string
          user_id?: string | null
          wallet_transaction_id?: string | null
        }
        Update: {
          account_number?: string
          amount_paid_kobo?: number
          created_at?: string
          credited_kobo?: number
          id?: string
          provider?: string
          provider_transaction_id?: string
          status?: string
          user_id?: string | null
          wallet_transaction_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "payment_gateway_deposits_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      payment_gateway_settings: {
        Row: {
          api_key_encrypted: string | null
          api_secret_encrypted: string | null
          bank_codes: string[]
          business_id: string | null
          connection_status: string
          enabled: boolean
          id: boolean
          last_checked_at: string | null
          last_error: string | null
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          api_key_encrypted?: string | null
          api_secret_encrypted?: string | null
          bank_codes?: string[]
          business_id?: string | null
          connection_status?: string
          enabled?: boolean
          id?: boolean
          last_checked_at?: string | null
          last_error?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          api_key_encrypted?: string | null
          api_secret_encrypted?: string | null
          bank_codes?: string[]
          business_id?: string | null
          connection_status?: string
          enabled?: boolean
          id?: boolean
          last_checked_at?: string | null
          last_error?: string | null
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      paymentpoint_customer_identities: {
        Row: {
          created_at: string
          id: string
          identity_consent_at: string
          identity_fingerprint: string
          identity_type: string
          privacy_notice_version: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          identity_consent_at?: string
          identity_fingerprint: string
          identity_type: string
          privacy_notice_version?: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          identity_consent_at?: string
          identity_fingerprint?: string
          identity_type?: string
          privacy_notice_version?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "paymentpoint_customer_identities_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      paymentpoint_dynamic_accounts: {
        Row: {
          account_name: string | null
          account_number: string | null
          amount_kobo: number
          bank_code: string
          bank_name: string
          created_at: string
          id: string
          identity_id: string | null
          last_error: string | null
          paid_at: string | null
          provider_account_id: string | null
          provider_customer_id: string | null
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          account_name?: string | null
          account_number?: string | null
          amount_kobo: number
          bank_code?: string
          bank_name?: string
          created_at?: string
          id?: string
          identity_id?: string | null
          last_error?: string | null
          paid_at?: string | null
          provider_account_id?: string | null
          provider_customer_id?: string | null
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          account_name?: string | null
          account_number?: string | null
          amount_kobo?: number
          bank_code?: string
          bank_name?: string
          created_at?: string
          id?: string
          identity_id?: string | null
          last_error?: string | null
          paid_at?: string | null
          provider_account_id?: string | null
          provider_customer_id?: string | null
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "paymentpoint_dynamic_accounts_identity_id_fkey"
            columns: ["identity_id"]
            isOneToOne: false
            referencedRelation: "paymentpoint_customer_identities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "paymentpoint_dynamic_accounts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      profile_change_history: {
        Row: {
          changed_at: string
          changed_by: string | null
          changed_fields: string[]
          id: string
          new_values: NonNullable<Json>
          old_values: NonNullable<Json>
          profile_user_id: string
        }
        ComputedFields: never
        Insert: {
          changed_at?: string
          changed_by?: string | null
          changed_fields: string[]
          id?: string
          new_values: NonNullable<Json>
          old_values: NonNullable<Json>
          profile_user_id: string
        }
        Update: {
          changed_at?: string
          changed_by?: string | null
          changed_fields?: string[]
          id?: string
          new_values?: NonNullable<Json>
          old_values?: NonNullable<Json>
          profile_user_id?: string
        }
        Relationships: []
      }
      profiles: {
        Row: {
          created_at: string
          email: string
          email_verified: boolean
          full_name: string
          id: string
          invite_code: string
          phone: string
          phone_verified: boolean
          referred_by: string | null
          registration_source: Database["public"]["Enums"]["registration_source"]
          registration_source_other: string | null
          updated_at: string
          username: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          email: string
          email_verified?: boolean
          full_name: string
          id: string
          invite_code: string
          phone: string
          phone_verified?: boolean
          referred_by?: string | null
          registration_source?: Database["public"]["Enums"]["registration_source"]
          registration_source_other?: string | null
          updated_at?: string
          username: string
        }
        Update: {
          created_at?: string
          email?: string
          email_verified?: boolean
          full_name?: string
          id?: string
          invite_code?: string
          phone?: string
          phone_verified?: boolean
          referred_by?: string | null
          registration_source?: Database["public"]["Enums"]["registration_source"]
          registration_source_other?: string | null
          updated_at?: string
          username?: string
        }
        Relationships: [
          {
            foreignKeyName: "profiles_referred_by_fkey"
            columns: ["referred_by"]
            isOneToOne: false
            referencedRelation: "profiles"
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
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          auth: string
          created_at?: string
          endpoint: string
          id?: string
          p256dh: string
          updated_at?: string
          user_id: string
        }
        Update: {
          auth?: string
          created_at?: string
          endpoint?: string
          id?: string
          p256dh?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
      referral_audit: {
        Row: {
          actor_id: string | null
          created_at: string
          details: NonNullable<Json>
          event: string
          id: string
          subject_user_id: string | null
        }
        ComputedFields: never
        Insert: {
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event: string
          id?: string
          subject_user_id?: string | null
        }
        Update: {
          actor_id?: string | null
          created_at?: string
          details?: NonNullable<Json>
          event?: string
          id?: string
          subject_user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_audit_subject_user_id_fkey"
            columns: ["subject_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_qualifications: {
        Row: {
          id: string
          note: string | null
          qualifying_amount_kobo: number
          qualifying_wallet_transaction_id: string
          referred_user_id: string
          referrer_user_id: string
          verified_at: string
          verified_by: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          note?: string | null
          qualifying_amount_kobo: number
          qualifying_wallet_transaction_id: string
          referred_user_id: string
          referrer_user_id: string
          verified_at?: string
          verified_by?: string | null
        }
        Update: {
          id?: string
          note?: string | null
          qualifying_amount_kobo?: number
          qualifying_wallet_transaction_id?: string
          referred_user_id?: string
          referrer_user_id?: string
          verified_at?: string
          verified_by?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "referral_qualifications_qualifying_wallet_transaction_id_fkey"
            columns: ["qualifying_wallet_transaction_id"]
            isOneToOne: true
            referencedRelation: "wallet_transactions"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_qualifications_referred_user_id_fkey"
            columns: ["referred_user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_qualifications_referrer_user_id_fkey"
            columns: ["referrer_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_reward_claim_qualifications: {
        Row: {
          claim_id: string
          qualification_id: string
        }
        ComputedFields: never
        Insert: {
          claim_id: string
          qualification_id: string
        }
        Update: {
          claim_id?: string
          qualification_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_reward_claim_qualifications_claim_id_fkey"
            columns: ["claim_id"]
            isOneToOne: false
            referencedRelation: "referral_reward_claims"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_reward_claim_qualifications_qualification_id_fkey"
            columns: ["qualification_id"]
            isOneToOne: true
            referencedRelation: "referral_qualifications"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_reward_claims: {
        Row: {
          created_at: string
          data_mb: number
          data_plan_id: string | null
          delivered_at: string | null
          failure_reason: string | null
          id: string
          network: string
          network_id: string | null
          product_id: string | null
          provider_reference: string | null
          recipient_phone: string
          referrer_user_id: string
          reward_cycle: number
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          data_mb: number
          data_plan_id?: string | null
          delivered_at?: string | null
          failure_reason?: string | null
          id?: string
          network: string
          network_id?: string | null
          product_id?: string | null
          provider_reference?: string | null
          recipient_phone: string
          referrer_user_id: string
          reward_cycle: number
          status?: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          data_mb?: number
          data_plan_id?: string | null
          delivered_at?: string | null
          failure_reason?: string | null
          id?: string
          network?: string
          network_id?: string | null
          product_id?: string | null
          provider_reference?: string | null
          recipient_phone?: string
          referrer_user_id?: string
          reward_cycle?: number
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "referral_reward_claims_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "vtu_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "referral_reward_claims_referrer_user_id_fkey"
            columns: ["referrer_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      referral_reward_settings: {
        Row: {
          airtel_data_plan_id: string | null
          airtel_network_id: string | null
          enabled: boolean
          glo_data_plan_id: string | null
          glo_network_id: string | null
          id: boolean
          minimum_funding_kobo: number
          mtn_data_plan_id: string | null
          mtn_network_id: string | null
          required_referrals: number
          reward_data_mb: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          airtel_data_plan_id?: string | null
          airtel_network_id?: string | null
          enabled?: boolean
          glo_data_plan_id?: string | null
          glo_network_id?: string | null
          id?: boolean
          minimum_funding_kobo?: number
          mtn_data_plan_id?: string | null
          mtn_network_id?: string | null
          required_referrals?: number
          reward_data_mb?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          airtel_data_plan_id?: string | null
          airtel_network_id?: string | null
          enabled?: boolean
          glo_data_plan_id?: string | null
          glo_network_id?: string | null
          id?: boolean
          minimum_funding_kobo?: number
          mtn_data_plan_id?: string | null
          mtn_network_id?: string | null
          required_referrals?: number
          reward_data_mb?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      site_announcements: {
        Row: {
          created_at: string
          created_by: string | null
          ends_at: string | null
          id: string
          message: string
          published: boolean
          starts_at: string | null
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          id?: string
          message: string
          published?: boolean
          starts_at?: string | null
          title: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          created_by?: string | null
          ends_at?: string | null
          id?: string
          message?: string
          published?: boolean
          starts_at?: string | null
          title?: string
          updated_at?: string
        }
        Relationships: []
      }
      support_settings: {
        Row: {
          business_address: string
          business_address_public: boolean
          business_name: string
          email_enabled: boolean
          floating_button_enabled: boolean
          group_enabled: boolean
          id: boolean
          phone: string
          phone_enabled: boolean
          support_email: string
          support_hours: string
          updated_at: string
          updated_by: string | null
          whatsapp_enabled: boolean
          whatsapp_group_url: string
          whatsapp_number: string
        }
        ComputedFields: never
        Insert: {
          business_address?: string
          business_address_public?: boolean
          business_name?: string
          email_enabled?: boolean
          floating_button_enabled?: boolean
          group_enabled?: boolean
          id?: boolean
          phone?: string
          phone_enabled?: boolean
          support_email?: string
          support_hours?: string
          updated_at?: string
          updated_by?: string | null
          whatsapp_enabled?: boolean
          whatsapp_group_url?: string
          whatsapp_number?: string
        }
        Update: {
          business_address?: string
          business_address_public?: boolean
          business_name?: string
          email_enabled?: boolean
          floating_button_enabled?: boolean
          group_enabled?: boolean
          id?: boolean
          phone?: string
          phone_enabled?: boolean
          support_email?: string
          support_hours?: string
          updated_at?: string
          updated_by?: string | null
          whatsapp_enabled?: boolean
          whatsapp_group_url?: string
          whatsapp_number?: string
        }
        Relationships: []
      }
      user_notifications: {
        Row: {
          action_path: string | null
          created_at: string
          id: string
          message: string
          notification_type: string
          read_at: string | null
          source_key: string | null
          title: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          action_path?: string | null
          created_at?: string
          id?: string
          message: string
          notification_type: string
          read_at?: string | null
          source_key?: string | null
          title: string
          user_id: string
        }
        Update: {
          action_path?: string | null
          created_at?: string
          id?: string
          message?: string
          notification_type?: string
          read_at?: string | null
          source_key?: string | null
          title?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "user_notifications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      user_roles: {
        Row: {
          created_at: string
          id: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          role: Database["public"]["Enums"]["app_role"]
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          role?: Database["public"]["Enums"]["app_role"]
          user_id?: string
        }
        Relationships: []
      }
      vendor_market_daily_events: {
        Row: {
          campaign_id: string | null
          campaign_key: string | null
          event_count: number
          event_date: string
          event_type: string
          id: number
          product_id: string
          store_id: string
        }
        ComputedFields: never
        Insert: {
          campaign_id?: string | null
          campaign_key?: never
          event_count?: number
          event_date?: string
          event_type: string
          id?: never
          product_id: string
          store_id: string
        }
        Update: {
          campaign_id?: string | null
          campaign_key?: never
          event_count?: number
          event_date?: string
          event_type?: string
          id?: never
          product_id?: string
          store_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_market_daily_events_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "vendor_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_market_daily_events_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "vendor_stores"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_order_items: {
        Row: {
          id: string
          line_total_kobo: number
          order_id: string
          product_id: string | null
          product_image_url: string | null
          product_title: string
          quantity: number
          unit_price_kobo: number
        }
        ComputedFields: never
        Insert: {
          id?: string
          line_total_kobo: number
          order_id: string
          product_id?: string | null
          product_image_url?: string | null
          product_title: string
          quantity: number
          unit_price_kobo: number
        }
        Update: {
          id?: string
          line_total_kobo?: number
          order_id?: string
          product_id?: string | null
          product_image_url?: string | null
          product_title?: string
          quantity?: number
          unit_price_kobo?: number
        }
        Relationships: [
          {
            foreignKeyName: "vendor_order_items_order_id_fkey"
            columns: ["order_id"]
            isOneToOne: false
            referencedRelation: "vendor_orders"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_order_items_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "vendor_products"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_orders: {
        Row: {
          buyer_name: string
          buyer_note: string
          buyer_phone: string
          campaign_id: string | null
          campaign_title_snapshot: string | null
          created_at: string
          delivery_location: string
          id: string
          order_number: string
          owner_id: string
          payment_status: string
          status: string
          store_id: string
          total_kobo: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          buyer_name: string
          buyer_note?: string
          buyer_phone: string
          campaign_id?: string | null
          campaign_title_snapshot?: string | null
          created_at?: string
          delivery_location: string
          id?: string
          order_number?: string
          owner_id: string
          payment_status?: string
          status?: string
          store_id: string
          total_kobo: number
          updated_at?: string
        }
        Update: {
          buyer_name?: string
          buyer_note?: string
          buyer_phone?: string
          campaign_id?: string | null
          campaign_title_snapshot?: string | null
          created_at?: string
          delivery_location?: string
          id?: string
          order_number?: string
          owner_id?: string
          payment_status?: string
          status?: string
          store_id?: string
          total_kobo?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_orders_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "vendor_product_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_orders_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_orders_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "vendor_stores"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_product_campaigns: {
        Row: {
          campaign_type: string
          created_at: string
          discount_percent: number | null
          ends_at: string
          id: string
          is_active: boolean
          product_id: string
          promotional_price_kobo: number | null
          starts_at: string
          store_id: string
          title: string
        }
        ComputedFields: never
        Insert: {
          campaign_type: string
          created_at?: string
          discount_percent?: number | null
          ends_at: string
          id?: string
          is_active?: boolean
          product_id: string
          promotional_price_kobo?: number | null
          starts_at?: string
          store_id: string
          title: string
        }
        Update: {
          campaign_type?: string
          created_at?: string
          discount_percent?: number | null
          ends_at?: string
          id?: string
          is_active?: boolean
          product_id?: string
          promotional_price_kobo?: number | null
          starts_at?: string
          store_id?: string
          title?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_product_campaigns_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "vendor_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_product_campaigns_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "vendor_stores"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_product_daily_views: {
        Row: {
          product_id: string
          store_id: string
          view_count: number
          view_date: string
        }
        ComputedFields: never
        Insert: {
          product_id: string
          store_id: string
          view_count?: number
          view_date?: string
        }
        Update: {
          product_id?: string
          store_id?: string
          view_count?: number
          view_date?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_product_daily_views_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "vendor_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_product_daily_views_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "vendor_stores"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_products: {
        Row: {
          category: string
          created_at: string
          description: string
          featured_label: string
          featured_until: string | null
          id: string
          image_url: string | null
          is_available: boolean
          is_featured: boolean
          owner_id: string
          price_kobo: number
          state: string
          stock_quantity: number | null
          store_id: string
          title: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          category?: string
          created_at?: string
          description?: string
          featured_label?: string
          featured_until?: string | null
          id?: string
          image_url?: string | null
          is_available?: boolean
          is_featured?: boolean
          owner_id: string
          price_kobo: number
          state?: string
          stock_quantity?: number | null
          store_id: string
          title: string
          updated_at?: string
        }
        Update: {
          category?: string
          created_at?: string
          description?: string
          featured_label?: string
          featured_until?: string | null
          id?: string
          image_url?: string | null
          is_available?: boolean
          is_featured?: boolean
          owner_id?: string
          price_kobo?: number
          state?: string
          stock_quantity?: number | null
          store_id?: string
          title?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_products_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_products_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "vendor_stores"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_receipts: {
        Row: {
          created_at: string
          customer_name: string
          customer_phone: string
          id: string
          items: NonNullable<Json>
          note: string
          owner_id: string
          payment_confirmation: string
          payment_status: string
          receipt_number: string
          store_id: string
          subtotal_kobo: number
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          customer_name?: string
          customer_phone?: string
          id?: string
          items: NonNullable<Json>
          note?: string
          owner_id: string
          payment_confirmation?: string
          payment_status?: string
          receipt_number?: string
          store_id: string
          subtotal_kobo: number
        }
        Update: {
          created_at?: string
          customer_name?: string
          customer_phone?: string
          id?: string
          items?: NonNullable<Json>
          note?: string
          owner_id?: string
          payment_confirmation?: string
          payment_status?: string
          receipt_number?: string
          store_id?: string
          subtotal_kobo?: number
        }
        Relationships: [
          {
            foreignKeyName: "vendor_receipts_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_receipts_store_id_fkey"
            columns: ["store_id"]
            isOneToOne: false
            referencedRelation: "vendor_stores"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_stores: {
        Row: {
          created_at: string
          id: string
          logo_url: string | null
          owner_id: string
          pickup_delivery_note: string
          slug: string
          store_name: string
          tagline: string
          updated_at: string
          whatsapp_phone: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          logo_url?: string | null
          owner_id: string
          pickup_delivery_note?: string
          slug: string
          store_name: string
          tagline?: string
          updated_at?: string
          whatsapp_phone?: string
        }
        Update: {
          created_at?: string
          id?: string
          logo_url?: string | null
          owner_id?: string
          pickup_delivery_note?: string
          slug?: string
          store_name?: string
          tagline?: string
          updated_at?: string
          whatsapp_phone?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_stores_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_subscription_admin_log: {
        Row: {
          action: string
          admin_id: string
          created_at: string
          duration_days: number | null
          id: string
          plan_key: string | null
          reason: string
          subscription_id: string | null
          vendor_id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          admin_id: string
          created_at?: string
          duration_days?: number | null
          id?: string
          plan_key?: string | null
          reason?: string
          subscription_id?: string | null
          vendor_id: string
        }
        Update: {
          action?: string
          admin_id?: string
          created_at?: string
          duration_days?: number | null
          id?: string
          plan_key?: string | null
          reason?: string
          subscription_id?: string | null
          vendor_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_subscription_admin_log_admin_id_fkey"
            columns: ["admin_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_subscription_admin_log_vendor_id_fkey"
            columns: ["vendor_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      vendor_subscription_plans: {
        Row: {
          benefits: NonNullable<Json>
          description: string
          enabled: boolean
          features: NonNullable<Json>
          grace_days: number
          max_active_products: number | null
          monthly_price_kobo: number
          name: string
          plan_key: string
          popular: boolean
          updated_at: string
          updated_by: string | null
          weekly_price_kobo: number
        }
        ComputedFields: never
        Insert: {
          benefits?: NonNullable<Json>
          description?: string
          enabled?: boolean
          features?: NonNullable<Json>
          grace_days?: number
          max_active_products?: number | null
          monthly_price_kobo?: number
          name: string
          plan_key: string
          popular?: boolean
          updated_at?: string
          updated_by?: string | null
          weekly_price_kobo?: number
        }
        Update: {
          benefits?: NonNullable<Json>
          description?: string
          enabled?: boolean
          features?: NonNullable<Json>
          grace_days?: number
          max_active_products?: number | null
          monthly_price_kobo?: number
          name?: string
          plan_key?: string
          popular?: boolean
          updated_at?: string
          updated_by?: string | null
          weekly_price_kobo?: number
        }
        Relationships: []
      }
      vendor_subscriptions: {
        Row: {
          billing_period: string
          created_at: string
          expires_at: string | null
          id: string
          owner_id: string
          plan_key: string
          started_at: string
          status: string
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          billing_period: string
          created_at?: string
          expires_at?: string | null
          id?: string
          owner_id: string
          plan_key: string
          started_at?: string
          status?: string
          updated_at?: string
        }
        Update: {
          billing_period?: string
          created_at?: string
          expires_at?: string | null
          id?: string
          owner_id?: string
          plan_key?: string
          started_at?: string
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "vendor_subscriptions_owner_id_fkey"
            columns: ["owner_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vendor_subscriptions_plan_key_fkey"
            columns: ["plan_key"]
            isOneToOne: false
            referencedRelation: "vendor_subscription_plans"
            referencedColumns: ["plan_key"]
          },
        ]
      }
      vtu_configuration_audit: {
        Row: {
          action: string
          actor_id: string | null
          created_at: string
          entity_id: string
          entity_type: string
          id: string
        }
        ComputedFields: never
        Insert: {
          action: string
          actor_id?: string | null
          created_at?: string
          entity_id: string
          entity_type: string
          id?: string
        }
        Update: {
          action?: string
          actor_id?: string | null
          created_at?: string
          entity_id?: string
          entity_type?: string
          id?: string
        }
        Relationships: []
      }
      vtu_network_statuses: {
        Row: {
          id: string
          message: string
          network_name: string
          percentage: number
          status_level: string
          title: string
          updated_at: string | null
        }
        ComputedFields: never
        Insert: {
          id?: string
          message: string
          network_name: string
          percentage: number
          status_level: string
          title: string
          updated_at?: string | null
        }
        Update: {
          id?: string
          message?: string
          network_name?: string
          percentage?: number
          status_level?: string
          title?: string
          updated_at?: string | null
        }
        Relationships: []
      }
      vtu_products: {
        Row: {
          active: boolean
          archived: boolean
          cost_kobo: number | null
          created_at: string
          data_plan_id: number | null
          data_size_mb: number | null
          id: string
          markup_percent: number
          max_amount_kobo: number | null
          min_amount_kobo: number | null
          network_id: number
          network_name: string
          plan_name: string
          plan_type: string | null
          provider_id: string
          selling_price_kobo: number | null
          service: string
          validity: string | null
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          archived?: boolean
          cost_kobo?: number | null
          created_at?: string
          data_plan_id?: number | null
          data_size_mb?: number | null
          id?: string
          markup_percent?: number
          max_amount_kobo?: number | null
          min_amount_kobo?: number | null
          network_id: number
          network_name: string
          plan_name: string
          plan_type?: string | null
          provider_id: string
          selling_price_kobo?: number | null
          service: string
          validity?: string | null
        }
        Update: {
          active?: boolean
          archived?: boolean
          cost_kobo?: number | null
          created_at?: string
          data_plan_id?: number | null
          data_size_mb?: number | null
          id?: string
          markup_percent?: number
          max_amount_kobo?: number | null
          min_amount_kobo?: number | null
          network_id?: number
          network_name?: string
          plan_name?: string
          plan_type?: string | null
          provider_id?: string
          selling_price_kobo?: number | null
          service?: string
          validity?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "vtu_products_provider_id_fkey"
            columns: ["provider_id"]
            isOneToOne: false
            referencedRelation: "vtu_providers"
            referencedColumns: ["id"]
          },
        ]
      }
      vtu_providers: {
        Row: {
          adapter: string
          airtime_enabled: boolean
          api_token_encrypted: string | null
          connection_status: string
          created_at: string
          data_enabled: boolean
          enabled: boolean
          id: string
          last_authenticated_at: string | null
          last_checked_at: string | null
          last_error: string | null
          name: string
          transaction_pin_encrypted: string | null
        }
        ComputedFields: never
        Insert: {
          adapter: string
          airtime_enabled?: boolean
          api_token_encrypted?: string | null
          connection_status?: string
          created_at?: string
          data_enabled?: boolean
          enabled?: boolean
          id?: string
          last_authenticated_at?: string | null
          last_checked_at?: string | null
          last_error?: string | null
          name: string
          transaction_pin_encrypted?: string | null
        }
        Update: {
          adapter?: string
          airtime_enabled?: boolean
          api_token_encrypted?: string | null
          connection_status?: string
          created_at?: string
          data_enabled?: boolean
          enabled?: boolean
          id?: string
          last_authenticated_at?: string | null
          last_checked_at?: string | null
          last_error?: string | null
          name?: string
          transaction_pin_encrypted?: string | null
        }
        Relationships: []
      }
      vtu_purchase_attempts: {
        Row: {
          amount_kobo: number
          created_at: string
          data_drop_campaign_id: string | null
          data_drop_reservation_id: string | null
          network_name: string
          phone: string
          product_id: string | null
          provider: string
          provider_message: string | null
          provider_reference: string | null
          recipient_user_id: string | null
          reference: string
          request_id: string | null
          service: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_kobo: number
          created_at?: string
          data_drop_campaign_id?: string | null
          data_drop_reservation_id?: string | null
          network_name: string
          phone: string
          product_id?: string | null
          provider: string
          provider_message?: string | null
          provider_reference?: string | null
          recipient_user_id?: string | null
          reference: string
          request_id?: string | null
          service: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_kobo?: number
          created_at?: string
          data_drop_campaign_id?: string | null
          data_drop_reservation_id?: string | null
          network_name?: string
          phone?: string
          product_id?: string | null
          provider?: string
          provider_message?: string | null
          provider_reference?: string | null
          recipient_user_id?: string | null
          reference?: string
          request_id?: string | null
          service?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "vtu_purchase_attempts_data_drop_campaign_id_fkey"
            columns: ["data_drop_campaign_id"]
            isOneToOne: false
            referencedRelation: "data_drop_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vtu_purchase_attempts_data_drop_reservation_id_fkey"
            columns: ["data_drop_reservation_id"]
            isOneToOne: false
            referencedRelation: "data_drop_reservations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vtu_purchase_attempts_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "vtu_products"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "vtu_purchase_attempts_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      wallet_transactions: {
        Row: {
          amount_kobo: number
          balance_after_kobo: number
          category: Database["public"]["Enums"]["wallet_txn_category"]
          created_at: string
          description: string
          id: string
          reference: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_kobo: number
          balance_after_kobo: number
          category: Database["public"]["Enums"]["wallet_txn_category"]
          created_at?: string
          description: string
          id?: string
          reference: string
          user_id: string
        }
        Update: {
          amount_kobo?: number
          balance_after_kobo?: number
          category?: Database["public"]["Enums"]["wallet_txn_category"]
          created_at?: string
          description?: string
          id?: string
          reference?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallet_transactions_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "wallets"
            referencedColumns: ["user_id"]
          },
        ]
      }
      wallets: {
        Row: {
          balance_kobo: number
          created_at: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          balance_kobo?: number
          created_at?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          balance_kobo?: number
          created_at?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "wallets_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekend_giveaway_applications: {
        Row: {
          applied_at: string
          campaign_key: string
          id: string
          status: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          applied_at?: string
          campaign_key: string
          id?: string
          status?: string
          user_id: string
        }
        Update: {
          applied_at?: string
          campaign_key?: string
          id?: string
          status?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekend_giveaway_applications_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekend_giveaway_claim_details: {
        Row: {
          admin_resolution_note: string | null
          admin_resolved_by: string | null
          campaign_key: string
          created_at: string
          data_plan_id: string | null
          id: string
          network: string | null
          network_id: string | null
          provider_message: string | null
          provider_reference: string | null
          recipient_phone: string | null
          slot_id: string
          status: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          admin_resolution_note?: string | null
          admin_resolved_by?: string | null
          campaign_key: string
          created_at?: string
          data_plan_id?: string | null
          id?: string
          network?: string | null
          network_id?: string | null
          provider_message?: string | null
          provider_reference?: string | null
          recipient_phone?: string | null
          slot_id: string
          status?: string
          updated_at?: string
          user_id: string
        }
        Update: {
          admin_resolution_note?: string | null
          admin_resolved_by?: string | null
          campaign_key?: string
          created_at?: string
          data_plan_id?: string | null
          id?: string
          network?: string | null
          network_id?: string | null
          provider_message?: string | null
          provider_reference?: string | null
          recipient_phone?: string | null
          slot_id?: string
          status?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekend_giveaway_claim_details_slot_id_fkey"
            columns: ["slot_id"]
            isOneToOne: true
            referencedRelation: "weekend_giveaway_slots"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekend_giveaway_claim_details_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekend_giveaway_eligibility: {
        Row: {
          campaign_key: string
          successful_data_purchases: number
          user_id: string
          verified_at: string
        }
        ComputedFields: never
        Insert: {
          campaign_key: string
          successful_data_purchases?: number
          user_id: string
          verified_at?: string
        }
        Update: {
          campaign_key?: string
          successful_data_purchases?: number
          user_id?: string
          verified_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekend_giveaway_eligibility_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekend_giveaway_settings: {
        Row: {
          airtel_data_plan_id: string | null
          airtel_network_id: string | null
          announcement: string
          closes_at: string | null
          enabled: boolean
          glo_data_plan_id: string | null
          glo_network_id: string | null
          id: boolean
          maximum_winners: number
          minimum_data_purchases: number
          mtn_data_plan_id: string | null
          mtn_network_id: string | null
          opens_at: string | null
          reward_data_mb: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          airtel_data_plan_id?: string | null
          airtel_network_id?: string | null
          announcement?: string
          closes_at?: string | null
          enabled?: boolean
          glo_data_plan_id?: string | null
          glo_network_id?: string | null
          id?: boolean
          maximum_winners?: number
          minimum_data_purchases?: number
          mtn_data_plan_id?: string | null
          mtn_network_id?: string | null
          opens_at?: string | null
          reward_data_mb?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          airtel_data_plan_id?: string | null
          airtel_network_id?: string | null
          announcement?: string
          closes_at?: string | null
          enabled?: boolean
          glo_data_plan_id?: string | null
          glo_network_id?: string | null
          id?: boolean
          maximum_winners?: number
          minimum_data_purchases?: number
          mtn_data_plan_id?: string | null
          mtn_network_id?: string | null
          opens_at?: string | null
          reward_data_mb?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      weekend_giveaway_slots: {
        Row: {
          campaign_key: string
          claimed_at: string | null
          id: string
          slot_number: number
          status: string
          user_id: string | null
        }
        ComputedFields: never
        Insert: {
          campaign_key: string
          claimed_at?: string | null
          id?: string
          slot_number: number
          status?: string
          user_id?: string | null
        }
        Update: {
          campaign_key?: string
          claimed_at?: string | null
          id?: string
          slot_number?: number
          status?: string
          user_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "weekend_giveaway_slots_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_flash_cycles: {
        Row: {
          claimed_slots: number
          created_at: string
          drop_opens_at: string
          flash_allowances_per_winner: number
          guaranteed_buys_per_pass: number
          guaranteed_cost_kobo: number
          guaranteed_price_kobo: number
          id: string
          max_loss_per_winner_kobo: number
          pass_fee_kobo: number
          pass_opens_at: string
          passes_sold: number
          promo_pool_kobo: number
          promo_share_kobo: number
          total_cash_kobo: number
          total_slots: number
          updated_at: string
          week_closes_at: string
          week_start_date: string
        }
        ComputedFields: never
        Insert: {
          claimed_slots?: number
          created_at?: string
          drop_opens_at: string
          flash_allowances_per_winner: number
          guaranteed_buys_per_pass: number
          guaranteed_cost_kobo: number
          guaranteed_price_kobo: number
          id?: string
          max_loss_per_winner_kobo?: number
          pass_fee_kobo: number
          pass_opens_at: string
          passes_sold?: number
          promo_pool_kobo?: number
          promo_share_kobo: number
          total_cash_kobo?: number
          total_slots?: number
          updated_at?: string
          week_closes_at: string
          week_start_date: string
        }
        Update: {
          claimed_slots?: number
          created_at?: string
          drop_opens_at?: string
          flash_allowances_per_winner?: number
          guaranteed_buys_per_pass?: number
          guaranteed_cost_kobo?: number
          guaranteed_price_kobo?: number
          id?: string
          max_loss_per_winner_kobo?: number
          pass_fee_kobo?: number
          pass_opens_at?: string
          passes_sold?: number
          promo_pool_kobo?: number
          promo_share_kobo?: number
          total_cash_kobo?: number
          total_slots?: number
          updated_at?: string
          week_closes_at?: string
          week_start_date?: string
        }
        Relationships: []
      }
      weekly_flash_passes: {
        Row: {
          amount_paid_kobo: number
          created_at: string
          cycle_id: string
          flash_buys_used: number
          flash_slot_claimed: boolean
          guaranteed_buys_used: number
          id: string
          reference: string
          request_id: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_paid_kobo: number
          created_at?: string
          cycle_id: string
          flash_buys_used?: number
          flash_slot_claimed?: boolean
          guaranteed_buys_used?: number
          id?: string
          reference: string
          request_id: string
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_paid_kobo?: number
          created_at?: string
          cycle_id?: string
          flash_buys_used?: number
          flash_slot_claimed?: boolean
          guaranteed_buys_used?: number
          id?: string
          reference?: string
          request_id?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_flash_passes_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "weekly_flash_cycles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_flash_passes_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_flash_plans: {
        Row: {
          active: boolean
          cost_kobo: number
          created_at: string
          id: string
          network_name: string
          plan_name: string
          plan_size_mb: number
          product_id: string | null
          promo_price_kobo: number
          sort_order: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          active?: boolean
          cost_kobo: number
          created_at?: string
          id?: string
          network_name: string
          plan_name: string
          plan_size_mb: number
          product_id?: string | null
          promo_price_kobo: number
          sort_order?: number
          updated_at?: string
        }
        Update: {
          active?: boolean
          cost_kobo?: number
          created_at?: string
          id?: string
          network_name?: string
          plan_name?: string
          plan_size_mb?: number
          product_id?: string | null
          promo_price_kobo?: number
          sort_order?: number
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_flash_plans_product_id_fkey"
            columns: ["product_id"]
            isOneToOne: false
            referencedRelation: "vtu_products"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_flash_purchases: {
        Row: {
          amount_kobo: number
          cost_kobo: number
          created_at: string
          cycle_id: string
          data_plan_id: number
          dispatched_at: string | null
          id: string
          network_id: number
          network_name: string
          pass_id: string
          phone: string
          plan_id: string | null
          plan_name: string
          plan_size_mb: number
          product_id: string
          provider_adapter: string
          provider_id: string
          provider_message: string | null
          provider_reference: string | null
          purchase_type: string
          reference: string
          request_id: string
          status: string
          subsidy_kobo: number
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_kobo: number
          cost_kobo: number
          created_at?: string
          cycle_id: string
          data_plan_id: number
          dispatched_at?: string | null
          id?: string
          network_id: number
          network_name: string
          pass_id: string
          phone: string
          plan_id?: string | null
          plan_name: string
          plan_size_mb: number
          product_id: string
          provider_adapter: string
          provider_id: string
          provider_message?: string | null
          provider_reference?: string | null
          purchase_type: string
          reference: string
          request_id: string
          status?: string
          subsidy_kobo?: number
          updated_at?: string
          user_id: string
        }
        Update: {
          amount_kobo?: number
          cost_kobo?: number
          created_at?: string
          cycle_id?: string
          data_plan_id?: number
          dispatched_at?: string | null
          id?: string
          network_id?: number
          network_name?: string
          pass_id?: string
          phone?: string
          plan_id?: string | null
          plan_name?: string
          plan_size_mb?: number
          product_id?: string
          provider_adapter?: string
          provider_id?: string
          provider_message?: string | null
          provider_reference?: string | null
          purchase_type?: string
          reference?: string
          request_id?: string
          status?: string
          subsidy_kobo?: number
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_flash_purchases_cycle_id_fkey"
            columns: ["cycle_id"]
            isOneToOne: false
            referencedRelation: "weekly_flash_cycles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_flash_purchases_pass_id_fkey"
            columns: ["pass_id"]
            isOneToOne: false
            referencedRelation: "weekly_flash_passes"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_flash_purchases_plan_id_fkey"
            columns: ["plan_id"]
            isOneToOne: false
            referencedRelation: "weekly_flash_plans"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_flash_purchases_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_flash_settings: {
        Row: {
          drop_open_dow: number
          drop_open_time: string
          enabled: boolean
          flash_allowances_per_winner: number
          guaranteed_buys_per_pass: number
          guaranteed_cost_kobo: number
          guaranteed_price_kobo: number
          guaranteed_product_id: string | null
          id: number
          pass_fee_kobo: number
          pass_open_dow: number
          pass_open_time: string
          promo_share_kobo: number
          updated_at: string
          week_close_dow: number
          week_close_time: string
        }
        ComputedFields: never
        Insert: {
          drop_open_dow?: number
          drop_open_time?: string
          enabled?: boolean
          flash_allowances_per_winner?: number
          guaranteed_buys_per_pass?: number
          guaranteed_cost_kobo?: number
          guaranteed_price_kobo?: number
          guaranteed_product_id?: string | null
          id?: number
          pass_fee_kobo?: number
          pass_open_dow?: number
          pass_open_time?: string
          promo_share_kobo?: number
          updated_at?: string
          week_close_dow?: number
          week_close_time?: string
        }
        Update: {
          drop_open_dow?: number
          drop_open_time?: string
          enabled?: boolean
          flash_allowances_per_winner?: number
          guaranteed_buys_per_pass?: number
          guaranteed_cost_kobo?: number
          guaranteed_price_kobo?: number
          guaranteed_product_id?: string | null
          id?: number
          pass_fee_kobo?: number
          pass_open_dow?: number
          pass_open_time?: string
          promo_share_kobo?: number
          updated_at?: string
          week_close_dow?: number
          week_close_time?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_flash_settings_guaranteed_product_id_fkey"
            columns: ["guaranteed_product_id"]
            isOneToOne: false
            referencedRelation: "vtu_products"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_referral_competition_entries: {
        Row: {
          created_at: string
          id: string
          purchase_reference: string
          qualified_at: string
          referred_user_id: string
          referrer_user_id: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          purchase_reference: string
          qualified_at: string
          referred_user_id: string
          referrer_user_id: string
          week_start: string
        }
        Update: {
          created_at?: string
          id?: string
          purchase_reference?: string
          qualified_at?: string
          referred_user_id?: string
          referrer_user_id?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_referral_competition_entries_purchase_reference_fkey"
            columns: ["purchase_reference"]
            isOneToOne: true
            referencedRelation: "vtu_purchase_attempts"
            referencedColumns: ["reference"]
          },
          {
            foreignKeyName: "weekly_referral_competition_entries_referred_user_id_fkey"
            columns: ["referred_user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "weekly_referral_competition_entries_referrer_user_id_fkey"
            columns: ["referrer_user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      weekly_referral_competition_settings: {
        Row: {
          enabled: boolean
          first_prize_kobo: number
          id: boolean
          second_prize_kobo: number
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          enabled?: boolean
          first_prize_kobo?: number
          id?: boolean
          second_prize_kobo?: number
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          enabled?: boolean
          first_prize_kobo?: number
          id?: boolean
          second_prize_kobo?: number
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
      weekly_referral_payout_requests: {
        Row: {
          account_holder_name: string | null
          account_number: string | null
          amount_kobo: number
          bank_name: string | null
          id: string
          paid_at: string | null
          paid_by: string | null
          payout_method: string
          place: number
          requested_at: string
          status: string
          user_id: string
          week_start: string
        }
        ComputedFields: never
        Insert: {
          account_holder_name?: string | null
          account_number?: string | null
          amount_kobo: number
          bank_name?: string | null
          id?: string
          paid_at?: string | null
          paid_by?: string | null
          payout_method: string
          place: number
          requested_at?: string
          status?: string
          user_id: string
          week_start: string
        }
        Update: {
          account_holder_name?: string | null
          account_number?: string | null
          amount_kobo?: number
          bank_name?: string | null
          id?: string
          paid_at?: string | null
          paid_by?: string | null
          payout_method?: string
          place?: number
          requested_at?: string
          status?: string
          user_id?: string
          week_start?: string
        }
        Relationships: [
          {
            foreignKeyName: "weekly_referral_payout_requests_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: false
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      welcome_airtime_campaigns: {
        Row: {
          airtime_amount_kobo: number
          claimed_slots: number
          created_at: string
          id: string
          is_active: boolean
          total_slots: number
          updated_at: string
        }
        ComputedFields: never
        Insert: {
          airtime_amount_kobo?: number
          claimed_slots?: number
          created_at?: string
          id?: string
          is_active?: boolean
          total_slots?: number
          updated_at?: string
        }
        Update: {
          airtime_amount_kobo?: number
          claimed_slots?: number
          created_at?: string
          id?: string
          is_active?: boolean
          total_slots?: number
          updated_at?: string
        }
        Relationships: []
      }
      welcome_airtime_claims: {
        Row: {
          amount_kobo: number
          campaign_id: string | null
          created_at: string
          id: string
          identity_id: string
          last_checked_at: string | null
          network_name: string
          phone: string
          provider_adapter: string | null
          provider_message: string | null
          provider_reference: string | null
          status: string
          updated_at: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          amount_kobo: number
          campaign_id?: string | null
          created_at?: string
          id?: string
          identity_id: string
          last_checked_at?: string | null
          network_name: string
          phone: string
          provider_adapter?: string | null
          provider_message?: string | null
          provider_reference?: string | null
          status?: string
          updated_at?: string | null
          user_id: string
        }
        Update: {
          amount_kobo?: number
          campaign_id?: string | null
          created_at?: string
          id?: string
          identity_id?: string
          last_checked_at?: string | null
          network_name?: string
          phone?: string
          provider_adapter?: string | null
          provider_message?: string | null
          provider_reference?: string | null
          status?: string
          updated_at?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "welcome_airtime_claims_campaign_id_fkey"
            columns: ["campaign_id"]
            isOneToOne: false
            referencedRelation: "welcome_airtime_campaigns"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "welcome_airtime_claims_identity_id_fkey"
            columns: ["identity_id"]
            isOneToOne: true
            referencedRelation: "paymentpoint_customer_identities"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "welcome_airtime_claims_user_id_fkey"
            columns: ["user_id"]
            isOneToOne: true
            referencedRelation: "profiles"
            referencedColumns: ["id"]
          },
        ]
      }
      welcome_bonus_settings: {
        Row: {
          amount_kobo: number
          enabled: boolean
          id: boolean
          updated_at: string
          updated_by: string | null
        }
        ComputedFields: never
        Insert: {
          amount_kobo?: number
          enabled?: boolean
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Update: {
          amount_kobo?: number
          enabled?: boolean
          id?: boolean
          updated_at?: string
          updated_by?: string | null
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      admin_grant_vendor_subscription: {
        Args: {
          _duration_days: number
          _plan_key: string
          _reason?: string
          _vendor_id: string
        }
        Returns: Json
      }
      admin_resolve_referral_reward_claim: {
        Args: { _claim_id: string; _note?: string; _status: string }
        Returns: boolean
      }
      admin_revoke_vendor_subscription: {
        Args: { _reason?: string; _subscription_id: string }
        Returns: boolean
      }
      admin_save_data_campaign: {
        Args: {
          _campaign_id: string
          _ends_at: string
          _is_active: boolean
          _network_name: string
          _plans: Json
          _provider_id: string
          _starts_at: string
          _total_slots: number
        }
        Returns: Json
      }
      admin_update_weekly_referral_payout: {
        Args: { _request_id: string; _status: string }
        Returns: boolean
      }
      admin_verify_referral_deposit: {
        Args: { _note?: string; _transaction_id: string }
        Returns: Json
      }
      arewabundle_apply_webhook: {
        Args: { _request_id: string; _response?: string; _status: string }
        Returns: Json
      }
      create_vendor_order: {
        Args: {
          _buyer_name: string
          _buyer_note?: string
          _buyer_phone: string
          _campaign_id?: string
          _delivery_location: string
          _product_id: string
          _quantity: number
        }
        Returns: Json
      }
      credit_paymentpoint_deposit: {
        Args: {
          _account_number: string
          _amount_paid_kobo: number
          _credited_kobo: number
          _transaction_id: string
        }
        Returns: Json
      }
      data_campaign_finalize_success: {
        Args: { _message?: string; _provider_txn: string; _purchase_id: string }
        Returns: Json
      }
      data_campaign_init_plan_purchase: {
        Args: {
          _campaign_id: string
          _campaign_plan_id: string
          _phone: string
          _request_id: string
        }
        Returns: Json
      }
      data_campaign_init_purchase: {
        Args: { _campaign_id: string; _phone: string; _request_id: string }
        Returns: Json
      }
      data_campaign_refund_purchase: {
        Args: { _message?: string; _purchase_id: string }
        Returns: Json
      }
      data_drop_activate_campaign: {
        Args: {
          _campaign_id: string
          _creator_id: string
          _provider_balance_kobo: number
        }
        Returns: {
          claimed_count: number
          code: string
          created_at: string
          creator_id: string
          expires_at: string | null
          funded_at: string | null
          funding_reference: string | null
          id: string
          max_claims: number
          network: string
          per_claim_mb: number
          product_id: string | null
          remaining_slots: number | null
          status: string
          title: string
          total_charge_kobo: number | null
          total_mb: number
          unit_price_kobo: number | null
        }
        SetofOptions: {
          from: "*"
          to: "data_drop_campaigns"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      data_drop_confirm_reservation:
        | {
            Args: { _phone?: string; _reservation_id: string; _token: string }
            Returns: Json
          }
        | {
            Args: { _phone?: string; _reservation_id: string; _token: string }
            Returns: {
              campaign_id: string
              claimed_at: string | null
              expires_at: string
              id: string
              phone: string | null
              reservation_token: string
              reserved_at: string
              status: string
              user_id: string | null
            }
            SetofOptions: {
              from: "*"
              to: "data_drop_reservations"
              isOneToOne: true
              isSetofReturn: false
            }
          }
      data_drop_create_draft: {
        Args: {
          _max_claims: number
          _network: string
          _title?: string
          _total_mb: number
        }
        Returns: Json
      }
      data_drop_delete_draft: {
        Args: { _campaign_id: string }
        Returns: boolean
      }
      data_drop_fund_campaign: {
        Args: { _campaign_id: string; _creator_id: string }
        Returns: Json
      }
      data_drop_funding_quote: { Args: { _campaign_id: string }; Returns: Json }
      data_drop_normalize_ng_phone: {
        Args: { _phone: string }
        Returns: string
      }
      data_drop_public_details: {
        Args: { _code: string }
        Returns: {
          available_slots: number
          claimed_count: number
          expires_at: string
          network: string
          per_claim_mb: number
          reserved_count: number
          title: string
        }[]
      }
      data_drop_refund_failed_slot: {
        Args: { _request_id: string; _response?: string }
        Returns: Json
      }
      data_drop_reserve: { Args: { _code: string }; Returns: Json }
      delete_data_campaign_preserve_history: {
        Args: { _campaign_id: string }
        Returns: Json
      }
      generate_invite_code: {
        Args: Record<PropertyKey, never>
        Returns: string
      }
      get_active_market_campaigns: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_admin_weekly_referral_competition: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_featured_market_deals: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_my_referral_dashboard: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_public_business_profile: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_vendor_campaign_analytics: {
        Args: { _days?: number; _store_id: string }
        Returns: Json
      }
      get_vendor_market_products: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      get_vendor_product: { Args: { _product_id: string }; Returns: Json }
      get_vendor_storefront: { Args: { _slug: string }; Returns: Json }
      get_weekend_rush_slot_statuses: {
        Args: { _campaign_key: string }
        Returns: {
          slot_number: number
          status: string
        }[]
      }
      get_weekly_referral_leaderboard: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      has_role: {
        Args: {
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      invite_code_is_valid: { Args: { _code: string }; Returns: boolean }
      invite_code_referrer_label: { Args: { _code: string }; Returns: string }
      purchase_vendor_subscription: {
        Args: { _billing_period: string; _plan_key: string }
        Returns: Json
      }
      record_vendor_market_event: {
        Args: {
          _campaign_id?: string
          _event_type: string
          _product_id: string
        }
        Returns: boolean
      }
      record_vendor_product_view: {
        Args: { _product_id: string }
        Returns: boolean
      }
      registration_conflicts:
        | { Args: { _email: string; _phone: string }; Returns: Json }
        | {
            Args: { _email: string; _phone: string; _username: string }
            Returns: Json
          }
      request_weekly_referral_payout: {
        Args: {
          _account_holder_name?: string
          _account_number?: string
          _bank_name?: string
          _method: string
        }
        Returns: string
      }
      reserve_referral_reward_claim: {
        Args: { _network: string; _phone: string; _product_id?: string }
        Returns: string
      }
      retry_referral_reward_claim: {
        Args: { _claim_id: string }
        Returns: string
      }
      vendor_active_product_limit: { Args: { _owner: string }; Returns: number }
      vendor_current_plan_key: { Args: { _owner: string }; Returns: string }
      vendor_feature_enabled: {
        Args: { _feature: string; _owner: string }
        Returns: boolean
      }
      vendor_product_public_allowed: {
        Args: {
          _created_at: string
          _owner: string
          _product: string
          _store: string
        }
        Returns: boolean
      }
      vtu_begin_data_purchase: {
        Args: {
          _phone: string
          _product_id: string
          _request_id: string
          _user_id: string
        }
        Returns: Json
      }
      wallet_post: {
        Args: {
          _amount_kobo: number
          _category: Database["public"]["Enums"]["wallet_txn_category"]
          _description: string
          _reference: string
          _user_id: string
        }
        Returns: string
      }
      weekend_rush_campaign_key: {
        Args: { p_opens_at: string }
        Returns: string
      }
      weekend_rush_claim_slot: {
        Args: Record<PropertyKey, never>
        Returns: Json
      }
      weekend_rush_refresh_eligibility: {
        Args: { p_campaign: string }
        Returns: undefined
      }
      weekend_rush_save_recipient: {
        Args: { _network: string; _phone: string }
        Returns: Json
      }
      weekly_flash_admin_report: { Args: { _cycle_id: string }; Returns: Json }
      weekly_flash_buy_pass: { Args: { _request_id: string }; Returns: Json }
      weekly_flash_buy_pass_base: {
        Args: { _request_id: string }
        Returns: Json
      }
      weekly_flash_claim_dispatch: {
        Args: { _purchase_id: string; _user_id: string }
        Returns: boolean
      }
      weekly_flash_current_cycle_base: {
        Args: Record<PropertyKey, never>
        Returns: {
          claimed_slots: number
          created_at: string
          drop_opens_at: string
          flash_allowances_per_winner: number
          guaranteed_buys_per_pass: number
          guaranteed_cost_kobo: number
          guaranteed_price_kobo: number
          id: string
          max_loss_per_winner_kobo: number
          pass_fee_kobo: number
          pass_opens_at: string
          passes_sold: number
          promo_pool_kobo: number
          promo_share_kobo: number
          total_cash_kobo: number
          total_slots: number
          updated_at: string
          week_closes_at: string
          week_start_date: string
        }
        SetofOptions: {
          from: "*"
          to: "weekly_flash_cycles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      weekly_flash_finalize_success: {
        Args: { _message?: string; _provider_txn: string; _purchase_id: string }
        Returns: Json
      }
      weekly_flash_get_or_create_current_cycle: {
        Args: Record<PropertyKey, never>
        Returns: {
          claimed_slots: number
          created_at: string
          drop_opens_at: string
          flash_allowances_per_winner: number
          guaranteed_buys_per_pass: number
          guaranteed_cost_kobo: number
          guaranteed_price_kobo: number
          id: string
          max_loss_per_winner_kobo: number
          pass_fee_kobo: number
          pass_opens_at: string
          passes_sold: number
          promo_pool_kobo: number
          promo_share_kobo: number
          total_cash_kobo: number
          total_slots: number
          updated_at: string
          week_closes_at: string
          week_start_date: string
        }
        SetofOptions: {
          from: "*"
          to: "weekly_flash_cycles"
          isOneToOne: true
          isSetofReturn: false
        }
      }
      weekly_flash_init_purchase: {
        Args: {
          _phone: string
          _plan_id: string
          _purchase_type: string
          _request_id: string
        }
        Returns: Json
      }
      weekly_flash_init_purchase_base: {
        Args: {
          _phone: string
          _plan_id: string
          _purchase_type: string
          _request_id: string
        }
        Returns: Json
      }
      weekly_flash_mark_uncertain: {
        Args: { _message?: string; _purchase_id: string }
        Returns: Json
      }
      weekly_flash_refund_purchase: {
        Args: { _message?: string; _purchase_id: string }
        Returns: Json
      }
      weekly_flash_refund_purchase_base: {
        Args: { _message?: string; _purchase_id: string }
        Returns: Json
      }
      weekly_flash_safety_version: {
        Args: Record<PropertyKey, never>
        Returns: number
      }
      weekly_flash_validate_configuration: {
        Args: Record<PropertyKey, never>
        Returns: undefined
      }
      welcome_airtime_finalize_claim: {
        Args: {
          _claim_id: string
          _provider_adapter?: string
          _provider_message?: string
          _provider_reference?: string
          _status: string
        }
        Returns: Json
      }
      welcome_airtime_reserve_slot:
        | { Args: { _network: string; _phone: string }; Returns: Json }
        | {
            Args: { _network: string; _phone: string; _user_id: string }
            Returns: Json
          }
    }
    Enums: {
      app_role: "admin" | "customer"
      registration_source:
        | "friends"
        | "whatsapp"
        | "facebook"
        | "instagram"
        | "tiktok"
        | "google_search"
        | "other"
      wallet_txn_category:
        | "deposit"
        | "promotional"
        | "reward"
        | "purchase"
        | "refund"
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
      app_role: ["admin", "customer"],
      registration_source: [
        "friends",
        "whatsapp",
        "facebook",
        "instagram",
        "tiktok",
        "google_search",
        "other",
      ],
      wallet_txn_category: [
        "deposit",
        "promotional",
        "reward",
        "purchase",
        "refund",
      ],
    },
  },
} as const
