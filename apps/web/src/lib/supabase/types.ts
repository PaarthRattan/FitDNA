
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "public": {
          Tables: {
            "ai_runs": {
                  Row: {
                    "cached_tokens": number | null,"created_at": string,"error": string | null,"id": number,"input_hash": string,"input_tokens": number | null,"latency_ms": number | null,"model": string,"output": Json | null,"output_tokens": number | null,"prompt_version": string,"status": string,"task": string
                  }
                  ComputedFields: never
                  Insert: {
                    "cached_tokens"?: number | null,"created_at"?: string,"error"?: string | null,"id"?: never,"input_hash": string,"input_tokens"?: number | null,"latency_ms"?: number | null,"model": string,"output"?: Json | null,"output_tokens"?: number | null,"prompt_version": string,"status": string,"task": string
                  }
                  Update: {
                    "cached_tokens"?: number | null,"created_at"?: string,"error"?: string | null,"id"?: never,"input_hash"?: string,"input_tokens"?: number | null,"latency_ms"?: number | null,"model"?: string,"output"?: Json | null,"output_tokens"?: number | null,"prompt_version"?: string,"status"?: string,"task"?: string
                  }
                  Relationships: [
                    
                  ]
                },"avatars": {
                  Row: {
                    "body_coeffs": (number)[],"body_scales": NonNullable<Json>,"created_at": string,"glb_bytes": number,"pipeline_version": string,"scan_id": string,"shape_layout": string,"storage_path": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body_coeffs": (number)[],"body_scales": NonNullable<Json>,"created_at"?: string,"glb_bytes": number,"pipeline_version": string,"scan_id": string,"shape_layout": string,"storage_path": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "body_coeffs"?: (number)[],"body_scales"?: NonNullable<Json>,"created_at"?: string,"glb_bytes"?: number,"pipeline_version"?: string,"scan_id"?: string,"shape_layout"?: string,"storage_path"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "avatars_user_id_scan_id_fkey"
      columns: ["user_id","scan_id"]
isOneToOne: false
      referencedRelation: "scans"
      referencedColumns: ["user_id","id"]
    }
                  ]
                },"body_measurements": {
                  Row: {
                    "confidence": number,"created_at": string,"id": string,"name": string,"range_cm": number | null,"source": string,"updated_at": string,"user_id": string,"value_cm": number,"vendor_job_id": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "confidence": number,"created_at"?: string,"id"?: string,"name": string,"range_cm"?: number | null,"source": string,"updated_at"?: string,"user_id": string,"value_cm": number,"vendor_job_id"?: string | null
                  }
                  Update: {
                    "confidence"?: number,"created_at"?: string,"id"?: string,"name"?: string,"range_cm"?: number | null,"source"?: string,"updated_at"?: string,"user_id"?: string,"value_cm"?: number,"vendor_job_id"?: string | null
                  }
                  Relationships: [
                    
                  ]
                },"consents": {
                  Row: {
                    "action": string,"created_at": string,"id": number,"policy_version": string,"region": string | null,"scope": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"created_at"?: string,"id"?: never,"policy_version": string,"region"?: string | null,"scope": string,"user_id": string
                  }
                  Update: {
                    "action"?: string,"created_at"?: string,"id"?: never,"policy_version"?: string,"region"?: string | null,"scope"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"extension_connect_codes": {
                  Row: {
                    "code_hash": string,"created_at": string,"expires_at": string,"used_at": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "code_hash": string,"created_at"?: string,"expires_at": string,"used_at"?: string | null,"user_id": string
                  }
                  Update: {
                    "code_hash"?: string,"created_at"?: string,"expires_at"?: string,"used_at"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"fit_feedback": {
                  Row: {
                    "chest": string | null,"created_at": string,"id": string,"kept": boolean | null,"length": string | null,"overall": string,"purchase_id": string,"shoulder": string | null,"sleeve": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "chest"?: string | null,"created_at"?: string,"id"?: string,"kept"?: boolean | null,"length"?: string | null,"overall": string,"purchase_id": string,"shoulder"?: string | null,"sleeve"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "chest"?: string | null,"created_at"?: string,"id"?: string,"kept"?: boolean | null,"length"?: string | null,"overall"?: string,"purchase_id"?: string,"shoulder"?: string | null,"sleeve"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "fit_feedback_purchase_id_fkey"
      columns: ["purchase_id"]
isOneToOne: true
      referencedRelation: "purchases"
      referencedColumns: ["id"]
    }
                  ]
                },"fit_preferences": {
                  Row: {
                    "category": string,"created_at": string,"id": string,"text": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"created_at"?: string,"id"?: string,"text": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "category"?: string,"created_at"?: string,"id"?: string,"text"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"listing_extractions": {
                  Row: {
                    "confidence": number,"content_hash": string | null,"created_at": string,"extractor_version": string,"fields": NonNullable<Json>,"id": string,"listing_id": string,"source": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "confidence": number,"content_hash"?: string | null,"created_at"?: string,"extractor_version": string,"fields": NonNullable<Json>,"id"?: string,"listing_id": string,"source": string,"updated_at"?: string
                  }
                  Update: {
                    "confidence"?: number,"content_hash"?: string | null,"created_at"?: string,"extractor_version"?: string,"fields"?: NonNullable<Json>,"id"?: string,"listing_id"?: string,"source"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "listing_extractions_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    }
                  ]
                },"listing_imports": {
                  Row: {
                    "created_at": string,"error_code": string | null,"id": string,"listing_id": string,"origin": string,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"error_code"?: string | null,"id"?: string,"listing_id": string,"origin"?: string,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"error_code"?: string | null,"id"?: string,"listing_id"?: string,"origin"?: string,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "listing_imports_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    }
                  ]
                },"listing_overrides": {
                  Row: {
                    "category": string | null,"chest_basis": string | null,"chest_cm": number | null,"cleared": (string)[],"created_at": string,"length_cm": number | null,"listing_id": string,"shoulder_cm": number | null,"size_label": string | null,"sleeve_cm": number | null,"stretch": string | null,"title": string | null,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category"?: string | null,"chest_basis"?: string | null,"chest_cm"?: number | null,"cleared"?: (string)[],"created_at"?: string,"length_cm"?: number | null,"listing_id": string,"shoulder_cm"?: number | null,"size_label"?: string | null,"sleeve_cm"?: number | null,"stretch"?: string | null,"title"?: string | null,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "category"?: string | null,"chest_basis"?: string | null,"chest_cm"?: number | null,"cleared"?: (string)[],"created_at"?: string,"length_cm"?: number | null,"listing_id"?: string,"shoulder_cm"?: number | null,"size_label"?: string | null,"sleeve_cm"?: number | null,"stretch"?: string | null,"title"?: string | null,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "listing_overrides_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    }
                  ]
                },"listing_page_reads": {
                  Row: {
                    "ai_fields": Json | null,"condition": string | null,"content_hash": string,"currency": string | null,"extractor_version": string,"fields": NonNullable<Json>,"image_urls": (string)[],"listing_id": string,"price": number | null,"read_at": string,"size_label": string | null,"sizes": Json | null,"title": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "ai_fields"?: Json | null,"condition"?: string | null,"content_hash": string,"currency"?: string | null,"extractor_version": string,"fields"?: NonNullable<Json>,"image_urls"?: (string)[],"listing_id": string,"price"?: number | null,"read_at"?: string,"size_label"?: string | null,"sizes"?: Json | null,"title"?: string | null,"user_id": string
                  }
                  Update: {
                    "ai_fields"?: Json | null,"condition"?: string | null,"content_hash"?: string,"currency"?: string | null,"extractor_version"?: string,"fields"?: NonNullable<Json>,"image_urls"?: (string)[],"listing_id"?: string,"price"?: number | null,"read_at"?: string,"size_label"?: string | null,"sizes"?: Json | null,"title"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "listing_page_reads_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    }
                  ]
                },"listings": {
                  Row: {
                    "canonical_url": string,"condition": string | null,"content_hash": string | null,"created_at": string,"currency": string | null,"fetched_at": string | null,"gone_at": string | null,"id": string,"image_urls": (string)[],"is_demo": boolean,"marketplace": string,"price": number | null,"price_checked_at": string | null,"restock_claimed_until": string | null,"retention_until": string | null,"seller_rating": number | null,"site": string | null,"size_guide": Json | null,"size_label": string | null,"sizes": Json | null,"sizes_checked_at": string | null,"title": string | null,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "canonical_url": string,"condition"?: string | null,"content_hash"?: string | null,"created_at"?: string,"currency"?: string | null,"fetched_at"?: string | null,"gone_at"?: string | null,"id"?: string,"image_urls"?: (string)[],"is_demo"?: boolean,"marketplace": string,"price"?: number | null,"price_checked_at"?: string | null,"restock_claimed_until"?: string | null,"retention_until"?: string | null,"seller_rating"?: number | null,"site"?: string | null,"size_guide"?: Json | null,"size_label"?: string | null,"sizes"?: Json | null,"sizes_checked_at"?: string | null,"title"?: string | null,"updated_at"?: string
                  }
                  Update: {
                    "canonical_url"?: string,"condition"?: string | null,"content_hash"?: string | null,"created_at"?: string,"currency"?: string | null,"fetched_at"?: string | null,"gone_at"?: string | null,"id"?: string,"image_urls"?: (string)[],"is_demo"?: boolean,"marketplace"?: string,"price"?: number | null,"price_checked_at"?: string | null,"restock_claimed_until"?: string | null,"retention_until"?: string | null,"seller_rating"?: number | null,"site"?: string | null,"size_guide"?: Json | null,"size_label"?: string | null,"sizes"?: Json | null,"sizes_checked_at"?: string | null,"title"?: string | null,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"notifications": {
                  Row: {
                    "created_at": string,"id": string,"kind": string,"listing_id": string | null,"search_result_id": string | null,"seen_at": string | null,"size_label": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"kind": string,"listing_id"?: string | null,"search_result_id"?: string | null,"seen_at"?: string | null,"size_label"?: string | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"kind"?: string,"listing_id"?: string | null,"search_result_id"?: string | null,"seen_at"?: string | null,"size_label"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "notifications_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "notifications_search_result_id_user_id_fkey"
      columns: ["search_result_id","user_id"]
isOneToOne: false
      referencedRelation: "search_results"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"price_alerts": {
                  Row: {
                    "created_at": string,"currency": string,"listing_id": string,"notified_at": string | null,"start_price": number,"started_at": string,"target_price": number | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"currency": string,"listing_id": string,"notified_at"?: string | null,"start_price": number,"started_at"?: string,"target_price"?: number | null,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"currency"?: string,"listing_id"?: string,"notified_at"?: string | null,"start_price"?: number,"started_at"?: string,"target_price"?: number | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_alerts_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    }
                  ]
                },"price_observations": {
                  Row: {
                    "currency": string,"id": number,"listing_id": string,"observed_at": string,"price": number
                  }
                  ComputedFields: never
                  Insert: {
                    "currency": string,"id"?: never,"listing_id": string,"observed_at"?: string,"price": number
                  }
                  Update: {
                    "currency"?: string,"id"?: never,"listing_id"?: string,"observed_at"?: string,"price"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_observations_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    }
                  ]
                },"purchases": {
                  Row: {
                    "category": string,"engine_version": string,"id": string,"inputs_hash": string,"listing_id": string | null,"listing_title": string | null,"listing_url": string | null,"marketplace": string,"prediction": NonNullable<Json>,"purchased_at": string,"site": string | null,"size_label": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"engine_version": string,"id"?: string,"inputs_hash": string,"listing_id"?: string | null,"listing_title"?: string | null,"listing_url"?: string | null,"marketplace": string,"prediction": NonNullable<Json>,"purchased_at"?: string,"site"?: string | null,"size_label"?: string | null,"user_id": string
                  }
                  Update: {
                    "category"?: string,"engine_version"?: string,"id"?: string,"inputs_hash"?: string,"listing_id"?: string | null,"listing_title"?: string | null,"listing_url"?: string | null,"marketplace"?: string,"prediction"?: NonNullable<Json>,"purchased_at"?: string,"site"?: string | null,"size_label"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "purchases_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    }
                  ]
                },"reference_garments": {
                  Row: {
                    "category": string,"chest_basis": string,"chest_cm": number | null,"created_at": string,"fit_zone": string,"id": string,"length_cm": number | null,"shoulder_cm": number | null,"size_label": string | null,"sleeve_cm": number | null,"stretch": string,"title": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "category": string,"chest_basis"?: string,"chest_cm"?: number | null,"created_at"?: string,"fit_zone": string,"id"?: string,"length_cm"?: number | null,"shoulder_cm"?: number | null,"size_label"?: string | null,"sleeve_cm"?: number | null,"stretch"?: string,"title": string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "category"?: string,"chest_basis"?: string,"chest_cm"?: number | null,"created_at"?: string,"fit_zone"?: string,"id"?: string,"length_cm"?: number | null,"shoulder_cm"?: number | null,"size_label"?: string | null,"sleeve_cm"?: number | null,"stretch"?: string,"title"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"saved_listings": {
                  Row: {
                    "created_at": string,"listing_id": string,"user_id": string,"watch_in_stock": boolean | null,"watch_size": string | null
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"listing_id": string,"user_id": string,"watch_in_stock"?: boolean | null,"watch_size"?: string | null
                  }
                  Update: {
                    "created_at"?: string,"listing_id"?: string,"user_id"?: string,"watch_in_stock"?: boolean | null,"watch_size"?: string | null
                  }
                  Relationships: [
                    {
      foreignKeyName: "saved_listings_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    }
                  ]
                },"saved_searches": {
                  Row: {
                    "blocked_until": string | null,"category": string | null,"claimed_until": string | null,"created_at": string,"department": string | null,"domain": string,"enabled": boolean,"fail_count": number,"id": string,"interval_hours": number,"last_result_count": number | null,"last_run_at": string | null,"last_status": string | null,"marketplace": string,"max_price": number | null,"query": string,"size_labels": (string)[],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "blocked_until"?: string | null,"category"?: string | null,"claimed_until"?: string | null,"created_at"?: string,"department"?: string | null,"domain": string,"enabled"?: boolean,"fail_count"?: number,"id"?: string,"interval_hours"?: number,"last_result_count"?: number | null,"last_run_at"?: string | null,"last_status"?: string | null,"marketplace": string,"max_price"?: number | null,"query": string,"size_labels"?: (string)[],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "blocked_until"?: string | null,"category"?: string | null,"claimed_until"?: string | null,"created_at"?: string,"department"?: string | null,"domain"?: string,"enabled"?: boolean,"fail_count"?: number,"id"?: string,"interval_hours"?: number,"last_result_count"?: number | null,"last_run_at"?: string | null,"last_status"?: string | null,"marketplace"?: string,"max_price"?: number | null,"query"?: string,"size_labels"?: (string)[],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"scans": {
                  Row: {
                    "adult_attested": boolean,"created_at": string,"error_code": string | null,"height_cm": number,"id": string,"pipeline_version": string | null,"result": Json | null,"status": string,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "adult_attested": boolean,"created_at"?: string,"error_code"?: string | null,"height_cm": number,"id"?: string,"pipeline_version"?: string | null,"result"?: Json | null,"status"?: string,"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "adult_attested"?: boolean,"created_at"?: string,"error_code"?: string | null,"height_cm"?: number,"id"?: string,"pipeline_version"?: string | null,"result"?: Json | null,"status"?: string,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    
                  ]
                },"scrape_runs": {
                  Row: {
                    "created_at": string,"credits": number,"id": number,"kind": string,"marketplace": string,"ms": number | null,"status": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"credits"?: number,"id"?: never,"kind": string,"marketplace": string,"ms"?: number | null,"status": string
                  }
                  Update: {
                    "created_at"?: string,"credits"?: number,"id"?: never,"kind"?: string,"marketplace"?: string,"ms"?: number | null,"status"?: string
                  }
                  Relationships: [
                    
                  ]
                },"search_results": {
                  Row: {
                    "canonical_url": string,"currency": string | null,"first_seen_at": string,"hidden": boolean,"id": string,"image_url": string | null,"last_seen_at": string,"listing_id": string | null,"marketplace": string,"price": number | null,"saved_search_id": string,"size_label": string | null,"sizes": (string)[],"title": string | null,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "canonical_url": string,"currency"?: string | null,"first_seen_at"?: string,"hidden"?: boolean,"id"?: string,"image_url"?: string | null,"last_seen_at"?: string,"listing_id"?: string | null,"marketplace": string,"price"?: number | null,"saved_search_id": string,"size_label"?: string | null,"sizes"?: (string)[],"title"?: string | null,"user_id": string
                  }
                  Update: {
                    "canonical_url"?: string,"currency"?: string | null,"first_seen_at"?: string,"hidden"?: boolean,"id"?: string,"image_url"?: string | null,"last_seen_at"?: string,"listing_id"?: string | null,"marketplace"?: string,"price"?: number | null,"saved_search_id"?: string,"size_label"?: string | null,"sizes"?: (string)[],"title"?: string | null,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "search_results_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: false
      referencedRelation: "listings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "search_results_saved_search_id_user_id_fkey"
      columns: ["saved_search_id","user_id"]
isOneToOne: false
      referencedRelation: "saved_searches"
      referencedColumns: ["id","user_id"]
    }
                  ]
                },"size_charts": {
                  Row: {
                    "brand": string | null,"chest_basis": string,"created_at": string,"extractor_version": string,"id": string,"listing_id": string,"rows": NonNullable<Json>,"source": string,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "brand"?: string | null,"chest_basis": string,"created_at"?: string,"extractor_version": string,"id"?: string,"listing_id": string,"rows": NonNullable<Json>,"source": string,"updated_at"?: string
                  }
                  Update: {
                    "brand"?: string | null,"chest_basis"?: string,"created_at"?: string,"extractor_version"?: string,"id"?: string,"listing_id"?: string,"rows"?: NonNullable<Json>,"source"?: string,"updated_at"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "size_charts_listing_id_fkey"
      columns: ["listing_id"]
isOneToOne: true
      referencedRelation: "listings"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "claim_due_prices":
{ Args: { "p_alert_days": number,"p_every_hours": number,"p_lease_seconds": number,"p_limit": number }; Returns: {
              "canonical_url": string,"id": string,"marketplace": string
            }[]
                           },
"claim_due_restocks":
{ Args: { "p_every_hours": number,"p_lease_seconds": number,"p_limit": number }; Returns: {
              "canonical_url": string,"id": string,"marketplace": string
            }[]
                           },
"claim_due_searches":
{ Args: { "p_lease_seconds": number,"p_limit": number }; Returns: {
              "blocked_until": string | null,
"category": string | null,
"claimed_until": string | null,
"created_at": string,
"department": string | null,
"domain": string,
"enabled": boolean,
"fail_count": number,
"id": string,
"interval_hours": number,
"last_result_count": number | null,
"last_run_at": string | null,
"last_status": string | null,
"marketplace": string,
"max_price": number | null,
"query": string,
"size_labels": (string)[],
"updated_at": string,
"user_id": string
            }[]
                          SetofOptions: {
        from: "*"
        to: "saved_searches"
        isOneToOne: false
        isSetofReturn: true
      } },
"has_current_consent":
{ Args: { "p_scope": string }; Returns: boolean
                           },
"purge_expired":
{ Args: Record<PropertyKey, never>; Returns: {
              "ai_runs_deleted": number,"listings_deleted": number,"notifications_deleted": number,"page_reads_deleted": number,"scans_deleted": number,"scrape_runs_deleted": number,"search_results_deleted": number
            }[]
                           },
"scrape_credits_since":
{ Args: { "p_since": string }; Returns: number
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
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
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "public": {
          Enums: {
            
          }
        }
} as const
