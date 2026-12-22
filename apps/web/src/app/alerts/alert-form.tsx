"use client";

import { useActionState } from "react";
import { FormError, TextField } from "@/components/form";
import { Button } from "@/components/ui";
import { formatPrice } from "@/lib/listings/labels";
import { watchPrice, type AlertFormState } from "./actions";

export function AlertForm({ listingId, price, currency }: { listingId: string; price: number; currency: string }) {
  const [state, formAction, pending] = useActionState<AlertFormState, FormData>(watchPrice, null);
  return (
    <form action={formAction} className="flex flex-col gap-3" noValidate>
      <FormError message={state?.errors.form} />
      <input type="hidden" name="id" value={listingId} />
      <TextField
        id="target"
        label={`Tell me when it drops to (${currency})`}
        numeric
        hint={`Leave blank for any drop below ${formatPrice(price, currency)}.`}
        defaultValue={state?.values.target}
        error={state?.errors.target}
      />
      <div>
        <Button type="submit" variant="secondary" disabled={pending}>
          {pending ? "Setting…" : "Set price alert"}
        </Button>
      </div>
    </form>
  );
}
