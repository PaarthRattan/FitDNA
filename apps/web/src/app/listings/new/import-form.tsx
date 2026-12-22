"use client";

import { useActionState } from "react";
import { FormError, TextField } from "@/components/form";
import { Button } from "@/components/ui";
import { SUPPORTED_SITES } from "@/lib/listings/url";
import { startImport, type FormState } from "../actions";

/** `defaultUrl`: a link to start with, e.g. a saved search's result. */
export function ImportForm({ defaultUrl }: { defaultUrl?: string }) {
  const [state, formAction, pending] = useActionState<FormState, FormData>(startImport, null);
  return (
    <form action={formAction} className="flex flex-col gap-4" noValidate>
      <FormError message={state?.errors.form} />
      <TextField
        id="url"
        label="Link to the listing"
        required
        placeholder="https://www.grailed.com/listings/…"
        hint={`One product at a time, from any shop or resale site. Works best with ${SUPPORTED_SITES}`}
        defaultValue={state?.values.url ?? defaultUrl}
        error={state?.errors.url}
      />
      <div>
        <Button type="submit" disabled={pending}>
          {pending ? "Starting…" : "Read this listing"}
        </Button>
      </div>
    </form>
  );
}
