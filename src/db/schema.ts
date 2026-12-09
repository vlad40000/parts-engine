import {
  boolean,
  bigserial,
  check,
  customType,
  date,
  index,
  integer,
  jsonb,
  numeric,
  uuid,
  pgTable,
  primaryKey,
  text,
  timestamp
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import type { ModelDiagrams } from "@/src/lib/model-diagrams";

const bytea = customType<{ data: Buffer; driverData: Buffer }>({ dataType: () => "bytea" });

/**
 * Parts Engine owns its own Neon database. It never writes to Ledger,
 * EbayDecisions or Image Finder databases (no cross-database foreign keys).
 */

// ---------------------------------------------------------------------------
// Settings — every threshold lives here, never as a literal.
// Current qualification model: Roadrunner Store Economics v7 (src/lib/economics.ts).
// ---------------------------------------------------------------------------
export const settings = pgTable("settings", {
  id: integer("id").primaryKey().default(1),
  // Legacy prototype GREENLIGHT columns. Kept for compatibility; they no longer drive any decision.
  feePct: numeric("fee_pct", { precision: 5, scale: 2 }).notNull().default("25.00"),
  defaultShipCost: numeric("default_ship_cost", { precision: 10, scale: 2 }).notNull().default("0.00"),
  minSellThroughPct: numeric("min_sell_through_pct", { precision: 5, scale: 2 }).notNull().default("20.00"),
  harvestCushion: numeric("harvest_cushion", { precision: 10, scale: 2 }).notNull().default("20.00"),
  minProfit: numeric("min_profit", { precision: 10, scale: 2 }).notNull().default("1.00"),
  stockWindowDays: integer("stock_window_days").notNull().default(30),
  // Non-management operations labor rate (v7: $15/hour), used for removal labor.
  laborRateHr: numeric("labor_rate_hr", { precision: 10, scale: 2 }).notNull().default("15.00"),
  // Whole-machine acquisition overhead; not part of harvested-part qualification.
  machineOverhead: numeric("machine_overhead", { precision: 10, scale: 2 }).notNull().default("30.00"),
  // Store Economics v7 planning assumptions.
  finalValueFeePct: numeric("final_value_fee_pct", { precision: 5, scale: 2 }).notNull().default("13.60"),
  promotedListingPct: numeric("promoted_listing_pct", { precision: 5, scale: 2 }).notNull().default("3.62"),
  marketplaceTaxPct: numeric("marketplace_tax_pct", { precision: 5, scale: 2 }).notNull().default("6.56"),
  perOrderFee: numeric("per_order_fee", { precision: 10, scale: 2 }).notNull().default("0.40"),
  defaultShipLabel: numeric("default_ship_label", { precision: 10, scale: 2 }).notNull().default("9.00"),
  packShipLabor: numeric("pack_ship_labor", { precision: 10, scale: 2 }).notNull().default("1.50"),
  ordinarySold90Minimum: integer("ordinary_sold_90_minimum").notNull().default(3),
  // Owner-set qualification thresholds. Deliberately null (unset) until entered.
  minimumSellThroughPct: numeric("minimum_sell_through_pct", { precision: 5, scale: 2 }),
  minimumProfitMarginPct: numeric("minimum_profit_margin_pct", { precision: 5, scale: 2 }),
  // Machine-type overhead per quick-sale harvested part.
  overheadRefrigerator: numeric("overhead_refrigerator", { precision: 10, scale: 2 }).notNull().default("3.48"),
  overheadWasher: numeric("overhead_washer", { precision: 10, scale: 2 }).notNull().default("4.65"),
  overheadRange: numeric("overhead_range", { precision: 10, scale: 2 }).notNull().default("5.07"),
  overheadDryer: numeric("overhead_dryer", { precision: 10, scale: 2 }).notNull().default("5.43"),
  overheadDishwasher: numeric("overhead_dishwasher", { precision: 10, scale: 2 }).notNull().default("5.91"),
  overheadFallback: numeric("overhead_fallback", { precision: 10, scale: 2 }).notNull().default("5.07"),
  batchSize: integer("batch_size").notNull().default(10),
  marketStaleDays: integer("market_stale_days").notNull().default(30),
  donorAvailabilities: text("donor_availabilities").array().notNull()
    .default(sql`'{UNCHECKED,PARTS ONLY,NEEDS PARTS,PARTS PROGRAM}'::text[]`),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [check("settings_singleton", sql`${t.id} = 1`)]);

// ---------------------------------------------------------------------------
// Fleet — every machine on the lot. Purchaser fields are never imported.
// ---------------------------------------------------------------------------
export const fleetMachines = pgTable("fleet_machines", {
  machineNo: text("machine_no").primaryKey(),
  availability: text("availability").notNull().default("UNCHECKED"),
  /** A fleet UI status correction must survive later inventory imports. */
  statusOverride: boolean("status_override").notNull().default(false),
  applianceType: text("appliance_type").notNull().default(""),
  configuration: text("configuration"),
  brand: text("brand").notNull().default(""),
  brandKey: text("brand_key").notNull().default(""),
  modelRaw: text("model_raw").notNull().default(""),
  modelKey: text("model_key").notNull().default(""),
  serial: text("serial").notNull().default(""),
  color: text("color"),
  condition: text("condition"),
  location: text("location"),
  /** A manually entered location survives subsequent inventory imports. */
  locationOverride: boolean("location_override").notNull().default(false),
  diagnosis: text("diagnosis"),
  notes: text("notes"),
  listPrice: numeric("list_price", { precision: 10, scale: 2 }),
  acquiredAt: date("acquired_at"),
  identityStatus: text("identity_status").notNull().default("ok"),
  suspectFamilies: text("suspect_families").array().notNull().default(sql`'{}'::text[]`),
  ageFamily: text("age_family"),
  ageCandidateYears: integer("age_candidate_years").array().notNull().default(sql`'{}'::int[]`),
  ageMonth: integer("age_month"),
  ageWeek: integer("age_week"),
  ageConfidence: text("age_confidence").notNull().default("none"),
  ageNote: text("age_note"),
  source: text("source").notNull().default("import"),
  /**
   * Operational fields last set in Parts Engine (tech notes): condition, diagnosis, notes,
   * sticker_price. A workbook re-import keeps these values (owner decision 2026-10-29).
   * Status uses status_override and location uses location_override for the same purpose.
   */
  localFields: text("local_fields").array().notNull().default(sql`'{}'::text[]`),
  stickerPrice: numeric("sticker_price", { precision: 10, scale: 2 }),
  /**
   * When the newest accepted decision on this machine was observed (status, condition, location,
   * diagnosis, sticker price or a part): a tech note's written date, or the moment of a Fleet edit
   * or location check. An older note never overrides a newer decision; see docs/TECH_NOTES.md.
   */
  lastFieldUpdateAt: timestamp("last_field_update_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [
  index("fleet_model_idx").on(t.brandKey, t.modelKey),
  index("fleet_availability_idx").on(t.availability),
  check("fleet_identity_check", sql`${t.identityStatus} in ('ok','needs_nameplate')`),
  check("fleet_age_conf_check", sql`${t.ageConfidence} in ('unique','ambiguous','none')`)
]);

/** Append-only manual status-change history. No user identity is stored: the app has no login accounts. */
export const fleetStatusEvents = pgTable("fleet_status_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  machineNo: text("machine_no").notNull().references(() => fleetMachines.machineNo),
  previousStatus: text("previous_status").notNull(),
  nextStatus: text("next_status").notNull(),
  source: text("source").notNull().default("fleet_ui"),
  /** Set when the change came from an applied tech note. */
  techNoteId: uuid("tech_note_id").references(() => techNotes.id),
  /** When the status was observed (a tech note's written date). Null: the change time. */
  observedAt: timestamp("observed_at", { withTimezone: true }),
  changedAt: timestamp("changed_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [
  index("fleet_status_events_machine_time_idx").on(t.machineNo, t.changedAt),
  check("fleet_status_events_changed_valid", sql`${t.previousStatus} <> ${t.nextStatus}`)
]);

/** Where machines can be. Seeded from imported locations; tech notes can add new ones and aliases. */
export const fleetLocations = pgTable("fleet_locations", {
  name: text("name").primaryKey(),
  /** Other ways the shop writes this place (normalized: lower case, words only). */
  aliases: text("aliases").array().notNull().default(sql`'{}'::text[]`),
  /** Printed on the tech-note cards. Off-lot pseudo-locations ($$$SOLD$$$, Scraped) are not. */
  onCard: boolean("on_card").notNull().default(true),
  sortOrder: integer("sort_order").notNull().default(100),
  source: text("source").notNull().default("import"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [check("fleet_locations_name_valid", sql`btrim(${t.name}) <> ''`)]);

/**
 * One photographed (or typed) tech note. The reading is what the card says; nothing reaches
 * fleet_machines until every clarifying question is answered and the note is applied.
 */
export const techNotes = pgTable("tech_notes", {
  id: uuid("id").primaryKey(),
  status: text("status").notNull().default("open"),
  origin: text("origin").notNull(),
  card: text("card"),
  photoType: text("photo_type"),
  photo: bytea("photo"),
  photoSha256: text("photo_sha256"),
  photoBytes: integer("photo_bytes"),
  readerModel: text("reader_model"),
  readerError: text("reader_error"),
  reading: jsonb("reading"),
  /** Answers given so far (saved with "Save for later"). */
  answers: jsonb("answers").notNull().default(sql`'{}'::jsonb`),
  appliedPlan: jsonb("applied_plan"),
  /** The date written on the note (observation), as applied. created_at is the upload time. */
  observedOn: date("observed_on"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  appliedAt: timestamp("applied_at", { withTimezone: true })
}, (t) => [
  index("tech_notes_created_idx").on(t.createdAt),
  check("tech_notes_status_check", sql`${t.status} in ('open','applied','discarded')`),
  check("tech_notes_origin_check", sql`${t.origin} in ('photo','manual')`)
]);

/** Append-only history of operational field changes made in Parts Engine. */
export const fleetFieldEvents = pgTable("fleet_field_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  machineNo: text("machine_no").notNull().references(() => fleetMachines.machineNo),
  field: text("field").notNull(),
  previousValue: text("previous_value"),
  nextValue: text("next_value"),
  source: text("source").notNull().default("tech_note"),
  techNoteId: uuid("tech_note_id").references(() => techNotes.id),
  /** When the value was observed (a tech note's written date). Null: the change time. */
  observedAt: timestamp("observed_at", { withTimezone: true }),
  /**
   * False: history only. An older note's value that was not applied because a newer decision
   * already set the field (status rows of this kind live here, not in fleet_status_events).
   */
  applied: boolean("applied").notNull().default(true),
  /**
   * True: the note confirmed the value already on record (same before and after). Kept so a later
   * upload of an older note cannot override an observation that was newer.
   */
  confirmation: boolean("confirmation").notNull().default(false),
  changedAt: timestamp("changed_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [
  index("fleet_field_events_machine_time_idx").on(t.machineNo, t.changedAt),
  check("fleet_field_events_field_valid", sql`${t.field} in ('status','condition','location','diagnosis','notes','sticker_price')`),
  // Status changes live in fleet_status_events; here only history-only rows and confirmations.
  check("fleet_field_events_status_valid", sql`${t.field} <> 'status' or not ${t.applied} or ${t.confirmation}`),
  check("fleet_field_events_changed_valid", sql`(${t.previousValue} is distinct from ${t.nextValue}) <> ${t.confirmation}`)
]);
/**
 * Every part decision a tech note records, applied or history only. Only failed, missing and
 * removed change availability (machine_part_state); suspected and needed parts stay on pick lists
 * marked test first, and replaced records a swap.
 */
export const fleetPartEvents = pgTable("fleet_part_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  machineNo: text("machine_no").notNull().references(() => fleetMachines.machineNo),
  /** Null when the note names a part without a number that matches the parts list. */
  mpnCanonical: text("mpn_canonical"),
  mpnDisplay: text("mpn_display"),
  partName: text("part_name").notNull().default(""),
  kind: text("kind").notNull(),
  otherMachine: text("other_machine"),
  applied: boolean("applied").notNull().default(true),
  source: text("source").notNull().default("tech_note"),
  techNoteId: uuid("tech_note_id").references(() => techNotes.id),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [
  index("fleet_part_events_machine_idx").on(t.machineNo, t.observedAt),
  // "cleared": a part state removed by hand (machine page undo), kept so chronology remembers it.
  check("fleet_part_events_kind_valid", sql`${t.kind} in ('suspected','needed','failed','missing','replaced','removed','cleared')`)
]);

/**
 * VERIFY LOCATION: a recorded location that conflicts with the machine's location on record.
 * Open until someone checks where the machine physically is (resolved_at).
 */
export const fleetLocationChecks = pgTable("fleet_location_checks", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  machineNo: text("machine_no").notNull().references(() => fleetMachines.machineNo),
  previousLocation: text("previous_location"),
  recordedLocation: text("recorded_location").notNull(),
  techNoteId: uuid("tech_note_id").references(() => techNotes.id),
  observedAt: timestamp("observed_at", { withTimezone: true }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolvedLocation: text("resolved_location")
}, (t) => [
  index("fleet_location_checks_open_idx").on(t.machineNo).where(sql`${t.resolvedAt} is null`),
  check("fleet_location_checks_resolution_valid", sql`(${t.resolvedAt} is null) = (${t.resolvedLocation} is null)`)
]);


// ---------------------------------------------------------------------------
// One parts list per brand+model, reused by every machine of that model
// ---------------------------------------------------------------------------
export const modelBomCache = pgTable("model_bom_cache", {
  brandKey: text("brand_key").notNull(),
  modelKey: text("model_key").notNull(),
  brandDisplay: text("brand_display").notNull(),
  modelDisplay: text("model_display").notNull(),
  status: text("status").notNull(),
  source: text("source"),
  sourceUrl: text("source_url"),
  rowCount: integer("row_count").notNull().default(0),
  droppedRows: integer("dropped_rows").notNull().default(0),
  attempts: jsonb("attempts").notNull().default(sql`'[]'::jsonb`),
  warnings: jsonb("warnings").notNull().default(sql`'[]'::jsonb`),
  fetchedAt: timestamp("fetched_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [
  primaryKey({ columns: [t.brandKey, t.modelKey] }),
  check("bom_status_check", sql`${t.status} in ('found','not_found','error')`)
]);

/** Reviewed catalog diagrams use the exact nameplate model and keep all callout rows. */
export const modelDiagrams = pgTable("model_diagrams", {
  brandKey: text("brand_key").notNull(),
  exactModel: text("exact_model").notNull(),
  sourceSha256: text("source_sha256").notNull(),
  evidence: jsonb("evidence").$type<ModelDiagrams>().notNull(),
  importedAt: timestamp("imported_at", { withTimezone: true }).notNull().defaultNow()
}, (t) => [
  primaryKey({ columns: [t.brandKey, t.exactModel] })
]);

/** BOM membership: this MPN is inside this model. Inverted, it is in-fleet fitment. */
export const modelPartEdges = pgTable("model_part_edges", {
  brandKey: text("brand_key").notNull(),
  modelKey: text("model_key").notNull(),
  mpnCanonical: text("mpn_canonical").notNull(),
  mpnDisplay: text("mpn_display").notNull(),
  description: text("description").notNull().default(""),
  diagramId: text("diagram_id").notNull().default(""),
  supplierPartId: text("supplier_part_id"),
  newPrice: numeric("new_price", { precision: 10, scale: 2 }),
  nla: boolean("nla").notNull().default(false),
  source: text("source").notNull()
}, (t) => [
  primaryKey({ columns: [t.brandKey, t.modelKey, t.mpnCanonical] }),
  index("edges_mpn_idx").on(t.mpnCanonical)
]);

export const mpnMaster = pgTable("mpn_master", {
  mpnCanonical: text("mpn_canonical").primaryKey(),
  mpnDisplay: text("mpn_display").notNull(),
  description: text("description").notNull().default(""),
  partFamily: text("part_family").notNull().default("other"),
  applianceHint: text("appliance_hint"),
  newPriceMin: numeric("new_price_min", { precision: 10, scale: 2 }),
  removalMin: numeric("removal_min", { precision: 6, scale: 1 }),
  removalSource: text("removal_source"),
  forceResearch: boolean("force_research").notNull().default(false),
  /** Packaging cost per part; null is planned as $0 (v7 workbook behavior). */
  packagingCost: numeric("packaging_cost", { precision: 10, scale: 2 }),
  /** Owner-approved exception to the ordinary 90-day sold-count minimum only. */
  strategicExceptionApproved: boolean("strategic_exception_approved").notNull().default(false),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
});

/** WP prefix, supersessions, typos. Every lookup resolves alias → canonical. */
export const mpnAlias = pgTable("mpn_alias", {
  aliasCanonical: text("alias_canonical").primaryKey(),
  mpnCanonical: text("mpn_canonical").notNull(),
  kind: text("kind").notNull(),
  source: text("source").notNull().default("manual")
}, (t) => [check("alias_kind_check", sql`${t.kind} in ('supersedes','wp_prefix','variant')`)]);

/**
 * Market evidence per MPN. Entered by hand or imported from EbayDecisions / the decision workbook.
 * sold_90 and active_qty are separate facts; exact-MPN sell-through is never derived from them.
 * source is a stable non-PII label (never the uploaded filename).
 */
export const marketFacts = pgTable("market_facts", {
  mpnCanonical: text("mpn_canonical").primaryKey(),
  sold90: integer("sold_90"),
  avgPrice: numeric("avg_price", { precision: 10, scale: 2 }),
  avgShip: numeric("avg_ship", { precision: 10, scale: 2 }),
  sellThroughPct: numeric("sell_through_pct", { precision: 6, scale: 2 }),
  /** Provenance of the exact-MPN sell-through value: 'manual' | 'research', null when there is none. */
  sellThroughSource: text("sell_through_source"),
  activeQty: integer("active_qty"),
  freeShipping: boolean("free_shipping").notNull().default(false),
  shipCost: numeric("ship_cost", { precision: 10, scale: 2 }),
  qtyOnHand: integer("qty_on_hand"),
  researchedAt: date("researched_at"),
  source: text("source").notNull().default("manual"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [
  check("market_facts_sell_through_source_check", sql`(${t.sellThroughPct} is null and ${t.sellThroughSource} is null)
    or (${t.sellThroughPct} is not null and ${t.sellThroughSource} is not null and ${t.sellThroughSource} in ('manual','research'))`)
]);

/**
 * Roadrunner's own realized sales, one row per sale event (order line) per MPN.
 * Separate from market_facts: this is "what has sold for us", not the wider market.
 * mpn_canonical is the D1 key of the MPN as sold (aliases are not applied).
 * Re-imports are idempotent on (source, source_event_id, mpn_canonical).
 * No purchaser fields: no buyer name/username/address/email/phone/payment/ZIP.
 * The uploaded filename is not stored either; it is user-controlled and may carry PII.
 */
export const roadrunnerSaleEvents = pgTable("roadrunner_sale_events", {
  source: text("source").notNull(),
  sourceEventId: text("source_event_id").notNull(),
  mpnCanonical: text("mpn_canonical").notNull(),
  mpnDisplay: text("mpn_display").notNull(),
  soldAt: date("sold_at").notNull(),
  quantity: integer("quantity").notNull(),
  itemPrice: numeric("item_price", { precision: 10, scale: 2 }),
  listedAt: date("listed_at"),
  daysToSell: integer("days_to_sell"),
  daysToSellSource: text("days_to_sell_source"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [
  primaryKey({ columns: [t.source, t.sourceEventId, t.mpnCanonical] }),
  index("sale_events_mpn_idx").on(t.mpnCanonical),
  check("sale_events_quantity_check", sql`${t.quantity} > 0`),
  check("sale_events_price_check", sql`${t.itemPrice} is null or ${t.itemPrice} >= 0`),
  check("sale_events_days_check", sql`${t.daysToSell} is null or ${t.daysToSell} >= 0`),
  check("sale_events_days_source_check", sql`${t.daysToSellSource} is null or ${t.daysToSellSource} in ('supplied','derived')`)
]);

/** Removal minutes: generic baseline by appliance + component (Removal Time Library). */
export const removalBaselines = pgTable("removal_baselines", {
  appliance: text("appliance").notNull(),
  component: text("component").notNull(),
  minutes: numeric("minutes", { precision: 6, scale: 1 }).notNull()
}, (t) => [primaryKey({ columns: [t.appliance, t.component] })]);

/**
 * Per-machine, per-part state so a gutted machine stops appearing on pick lists,
 * and a part that caused the failure is never pulled for sale.
 */
export const machinePartState = pgTable("machine_part_state", {
  machineNo: text("machine_no").notNull(),
  mpnCanonical: text("mpn_canonical").notNull(),
  state: text("state").notNull(),
  note: text("note"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  /** When a tech note observed this state (its written date). Null: updated_at. */
  observedAt: timestamp("observed_at", { withTimezone: true }),
  /**
   * Where a pulled part went (owner decision 2026-11-04; authoritative here): null (pulled, undecided),
   * 'ebay', 'listed', 'sold' or 'repair'. Unlisted deletes the row, so the part counts as on the machine again.
   */
  disposition: text("disposition"),
  /** Set when the part was marked Listed; kept through Sold so undo steps back to Listed. */
  listedAt: timestamp("listed_at", { withTimezone: true }),
  soldPrice: numeric("sold_price", { precision: 10, scale: 2 }),
  /** The fleet machine this part went into for a repair. */
  repairMachineNo: text("repair_machine_no")
}, (t) => [
  primaryKey({ columns: [t.machineNo, t.mpnCanonical] }),
  check("part_state_check", sql`${t.state} in ('pulled','failed','missing','skip')`),
  check("part_state_disposition_valid", sql`${t.disposition} is null or (${t.state} = 'pulled' and ${t.disposition} in ('ebay','listed','sold','repair'))`),
  check("part_state_sold_price_valid", sql`(${t.disposition} is not distinct from 'sold') = (${t.soldPrice} is not null) and (${t.soldPrice} is null or ${t.soldPrice} >= 0)`),
  check("part_state_repair_machine_valid", sql`(${t.disposition} is not distinct from 'repair') = (${t.repairMachineNo} is not null)`),
  check("part_state_listed_at_valid", sql`${t.listedAt} is null or ${t.disposition} in ('listed','sold')`)
]);

/**
 * Append-only audit of every eBay/Repair disposition choice and reversal.
 * Sold prices survive Undo, Unlisted and later Sold entries for the same part.
 * Source parts are linked to their donor Machine ID, not to transient part-state rows.
 */
export const machinePartDispositionEvents = pgTable("machine_part_disposition_events", {
  id: bigserial("id", { mode: "number" }).primaryKey(),
  machineNo: text("machine_no").notNull().references(() => fleetMachines.machineNo),
  mpnCanonical: text("mpn_canonical").notNull(),
  step: text("step").notNull(),
  previousDisposition: text("previous_disposition"),
  nextDisposition: text("next_disposition"),
  previousSoldPrice: numeric("previous_sold_price", { precision: 10, scale: 2 }),
  soldPrice: numeric("sold_price", { precision: 10, scale: 2 }),
  repairMachineNo: text("repair_machine_no"),
  recordedAt: timestamp("recorded_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [
  index("part_disposition_events_machine_time_idx").on(t.machineNo, t.recordedAt),
  check("part_disposition_events_step_valid", sql`${t.step} in ('ebay','repair','listed','sold','unlisted','back')`),
  check("part_disposition_events_sale_price_valid", sql`${t.soldPrice} is null or ${t.soldPrice} >= 0`)
]);

/** Shop-floor stopwatch observations. Completely separate from cost assumptions and inventory state. */
export const harvestTimeSessions = pgTable("harvest_time_sessions", {
  id: uuid("id").primaryKey(),
  machineNo: text("machine_no").notNull().references(() => fleetMachines.machineNo),
  observedOn: date("observed_on").notNull(),
  sharedAccessMin: numeric("shared_access_min", { precision: 8, scale: 2 }).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull()
}, (t) => [
  index("harvest_time_sessions_machine_idx").on(t.machineNo),
  check("harvest_time_access_nonnegative", sql`${t.sharedAccessMin} >= 0 and ${t.sharedAccessMin} <= 1440`)
]);
export const harvestTimeParts = pgTable("harvest_time_parts", {
  sessionId: uuid("session_id").notNull().references(() => harvestTimeSessions.id),
  mpnCanonical: text("mpn_canonical").notNull(),
  mpnDisplay: text("mpn_display").notNull(),
  removalMin: numeric("removal_min", { precision: 8, scale: 2 }).notNull(),
  testMin: numeric("test_min", { precision: 8, scale: 2 }).notNull().default("0")
}, (t) => [
  primaryKey({ columns: [t.sessionId, t.mpnCanonical] }),
  index("harvest_time_parts_mpn_idx").on(t.mpnCanonical),
  check("harvest_time_part_minutes_valid", sql`${t.removalMin} >= 0 and ${t.removalMin} <= 1440 and ${t.testMin} >= 0 and ${t.testMin} <= 1440`)
]);

/** Research history is separate from active market facts and physical inventory. */
export const researchEvidenceBatches = pgTable("research_evidence_batches", {
  id: uuid("id").primaryKey(),
  sourceSha256: text("source_sha256").notNull().unique(),
  source: text("source").notNull(),
  parserVersion: integer("parser_version").notNull(),
  metadata: jsonb("metadata").notNull(),
  counts: jsonb("counts").notNull(),
  createdAt: timestamp("created_at", {withTimezone:true}).defaultNow().notNull(),
  archivedAt: timestamp("archived_at", {withTimezone:true}),
  revision: integer("revision").default(0).notNull(),
  lifecycleEvents: jsonb("lifecycle_events").default([]).notNull()
}, (t) => [
  check("research_evidence_hash_valid", sql`${t.sourceSha256} ~ '^[a-f0-9]{64}$'`),
  check("research_evidence_revision_valid", sql`${t.revision} >= 0`)
]);
export const researchEvidenceRows = pgTable("research_evidence_rows", {
  batchId: uuid("batch_id").notNull().references(() => researchEvidenceBatches.id),
  inputMpnKey: text("input_mpn_key").notNull(),
  mpnDisplay: text("mpn_display").notNull(),
  resolvedMpnKey: text("resolved_mpn_key"),
  sourceRow: integer("source_row").notNull(),
  ownerDecision: text("owner_decision").notNull(),
  comparability: text("comparability").notNull(),
  observation: jsonb("observation").notNull()
}, (t) => [
  primaryKey({columns:[t.batchId,t.inputMpnKey]}),
  index("research_evidence_input_idx").on(t.inputMpnKey),
  index("research_evidence_resolved_idx").on(t.resolvedMpnKey),
  check("research_evidence_decision_valid", sql`${t.ownerDecision} in ('researched','owner_skip','unreviewed')`),
  check("research_evidence_comparability_valid", sql`${t.comparability} in ('unverified_aggregate','partial_exact_comparable','noncomparable','bundle_risk','unknown','owner_skip')`),
  check("research_evidence_row_valid", sql`${t.sourceRow} > 0 and ${t.inputMpnKey} ~ '^[A-Z0-9]{1,200}$'`)
]);

/** Immutable manual Product Research evidence, separate from authoritative market facts. */
export const productResearchObservations = pgTable("product_research_observations", {
  evidenceHash: text("evidence_hash").primaryKey(),
  mpnKey: text("mpn_key").notNull(),
  mpnDisplay: text("mpn_display").notNull(),
  originMachineNo: text("origin_machine_no").notNull(),
  windowEnd: date("window_end").notNull(),
  observedAt: timestamp("observed_at", {withTimezone:true}).notNull(),
  observation: jsonb("observation").notNull(),
  createdAt: timestamp("created_at", {withTimezone:true}).defaultNow().notNull()
}, (t)=>[
  index("product_research_mpn_window_idx").on(t.mpnKey,t.windowEnd,t.observedAt),
  check("product_research_hash_valid",sql`${t.evidenceHash} ~ '^[a-f0-9]{64}$'`),
  check("product_research_mpn_valid",sql`${t.mpnKey} ~ '^[A-Z0-9]{1,80}$' AND ${t.mpnKey} = regexp_replace(upper(${t.mpnDisplay}), '[^A-Z0-9]', '', 'g')`),
  check("product_research_observation_valid",sql`jsonb_typeof(${t.observation}) = 'object' AND ${t.observation}->>'source' IS NOT DISTINCT FROM 'ebay_product_research_manual' AND ${t.observation}->>'mpn' IS NOT DISTINCT FROM ${t.mpnDisplay} AND ${t.observation}->>'windowEnd' IS NOT DISTINCT FROM ${t.windowEnd}::text`)
]);
