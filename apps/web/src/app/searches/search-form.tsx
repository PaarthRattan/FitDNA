"use client";

import { useActionState } from "react";
import { FormError, SelectField, TextField } from "@/components/form";
import { Button, LABEL } from "@/components/ui";
import { SEARCH_INTERVALS } from "@/lib/searches/constants";
import { SEARCH_SIZE_OPTIONS } from "@/lib/searches/parse";
import { DEPARTMENTS, SEARCH_DOMAINS, SEARCH_SITES } from "@/lib/searches/sites";
import { GARMENT_CATEGORIES } from "@/lib/passport/fields";
import { saveSearch, type FormState } from "./actions";

const INTERVAL_LABELS: Record<number, string> = { 12: "Every 12 hours", 24: "Once a day", 48: "Every 2 days" };

/** Add a saved search, or change one (`initial` holds its current values). */
export function SearchForm({ initial }: { initial?: Record<string, string> }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(saveSearch, null);
  const values = state?.values ?? initial ?? {};
  const errors = state?.errors ?? {};
  const sizes = (values.sizes ?? "").split(",").filter(Boolean);
  const editing = Boolean(values.id);

  // React resets a form after its action, and a <select> goes back to the value it was
  // first rendered with. Keying the form on what was submitted remounts it with those values.
  const formKey = state ? JSON.stringify(state.values) : "initial";

  return (
    <form key={formKey} action={formAction} className="flex flex-col gap-4" noValidate>
      <FormError message={errors.form} />
      {editing && <input type="hidden" name="id" value={values.id} />}
      <TextField
        id="query"
        label="Search for"
        required
        maxLength={100}
        placeholder="arc'teryx beta jacket"
        defaultValue={values.query}
        error={errors.query}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField id="marketplace" label="Site" required options={SEARCH_SITES} defaultValue={values.marketplace || "grailed"} error={errors.marketplace} />
        <SelectField
          id="domain"
          label="eBay store"
          options={SEARCH_DOMAINS.ebay.map((d) => ({ value: d, label: d }))}
          defaultValue={values.domain || SEARCH_DOMAINS.ebay[0]}
          hint="Used for eBay searches only."
          error={errors.domain}
        />
        <SelectField
          id="department"
          label="Department"
          options={[{ value: "", label: "Any" }, ...DEPARTMENTS]}
          defaultValue={values.department ?? ""}
          hint="SSENSE needs one; the other sites search both."
          error={errors.department}
        />
        <SelectField
          id="category"
          label="Kind of garment"
          options={[{ value: "", label: "Any top or jacket" }, ...GARMENT_CATEGORIES]}
          defaultValue={values.category ?? ""}
          error={errors.category}
        />
      </div>
      <fieldset className="flex flex-col gap-1.5">
        <legend className={`${LABEL} mb-1`}>Sizes</legend>
        <div className="flex flex-wrap gap-1.5">
          {SEARCH_SIZE_OPTIONS.map((size) => (
            <label key={size} className="flex items-center gap-2 border border-ink bg-canvas px-2.5 py-1.5 cursor-pointer has-[:checked]:bg-sticker">
              <input type="checkbox" name="sizes" value={size} defaultChecked={sizes.includes(size)} className="accent-ink" />
              <span className="font-ui font-bold text-xs">{size}</span>
            </label>
          ))}
        </div>
        <p className="font-body text-xs text-[#333]">Leave them all empty to keep every size.</p>
      </fieldset>
      <div className="grid gap-4 sm:grid-cols-2">
        <TextField id="maxPrice" label="Top price" numeric placeholder="300" defaultValue={values.maxPrice} error={errors.maxPrice} hint="In the site's currency. Optional." />
        <SelectField
          id="interval"
          label="How often to check"
          options={SEARCH_INTERVALS.map((h) => ({ value: String(h), label: INTERVAL_LABELS[h] }))}
          defaultValue={values.interval || "24"}
          error={errors.interval}
        />
      </div>
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : editing ? "Save changes" : "Save this search"}
        </Button>
      </div>
    </form>
  );
}
