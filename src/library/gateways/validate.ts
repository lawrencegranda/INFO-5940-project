import { Ajv, type ValidateFunction } from "ajv";

// Internal, synchronous draft-07 validation. No remote schema loader or data repair.
// Compilation failures are handled by the adapter as caller configuration errors.
export function compileOutputSchema(schema: object): ValidateFunction {
  const ajv = new Ajv({
    strict: true,
    allErrors: false,
    ownProperties: true,
    coerceTypes: false,
    useDefaults: false,
    removeAdditional: false,
  });
  const validate = ajv.compile(schema);
  if ("$async" in validate) throw new Error("Async schemas are unsupported");
  return validate;
}
