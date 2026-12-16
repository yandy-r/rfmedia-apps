/**
 * The `rfmedia init` template, read off the config schema.
 *
 * A field appears in the template when its schema was built with
 * {@link templated} or carries a default; every other field is left out.
 */

import * as z from "zod";

const templateValues = z.registry<{ value: unknown }>();

/**
 * Marks a field as optional and gives it a starting value in the template.
 * `null` lists the field without choosing a value for the user.
 */
export function templated<S extends z.ZodType>(
  schema: S,
  value: z.output<S> | null,
): z.ZodOptional<S> {
  const field = schema.optional();
  templateValues.add(field, { value });
  return field;
}

/** Builds the template for a schema, or `undefined` when nothing in it is templated. */
export function buildTemplate(schema: z.core.$ZodType): unknown {
  const registered = templateValues.get(schema);
  if (registered !== undefined) return structuredClone(registered.value);
  if (schema instanceof z.ZodDefault) return schema.def.defaultValue;
  if (schema instanceof z.ZodOptional) return buildTemplate(schema.def.innerType);
  if (!(schema instanceof z.ZodObject)) return undefined;

  const entries = Object.entries(schema.shape)
    .map(([key, field]) => [key, buildTemplate(field)] as const)
    .filter(([, value]) => value !== undefined);
  return entries.length === 0 ? undefined : Object.fromEntries(entries);
}
