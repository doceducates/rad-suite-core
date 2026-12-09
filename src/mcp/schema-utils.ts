/**
 * Zod-to-OpenAI/MCP JSON Schema Converter
 * Layer 2 (Domain/Services) - Under 250 lines
 */

function zodFieldToSchema(field: any): { schema: Record<string, any>; optional: boolean } {
  let curr = field;
  let optional = false;
  while (curr?._def?.typeName === 'ZodOptional' || curr?._def?.typeName === 'ZodDefault') {
    optional = true;
    curr = curr._def.innerType;
  }
  const typeName = curr?._def?.typeName;
  const desc = curr?.description || field?.description;
  const schema: Record<string, any> = {};

  if (typeName === 'ZodNumber') schema.type = 'number';
  else if (typeName === 'ZodBoolean') schema.type = 'boolean';
  else if (typeName === 'ZodArray') {
    schema.type = 'array';
    schema.items = curr?._def?.type ? zodFieldToSchema(curr._def.type).schema : { type: 'string' };
  } else if (typeName === 'ZodEnum') {
    schema.type = 'string';
    schema.enum = curr._def.values;
  } else if (typeName === 'ZodObject') {
    Object.assign(schema, zodObjectToJsonSchema(curr));
  } else {
    schema.type = 'string';
  }
  if (desc) schema.description = desc;
  return { schema, optional };
}

export function zodObjectToJsonSchema(zodObj: any): Record<string, any> {
  const shape = zodObj?.shape || {};
  const properties: Record<string, any> = {};
  const required: string[] = [];
  for (const [key, field] of Object.entries<any>(shape)) {
    const { schema, optional } = zodFieldToSchema(field);
    properties[key] = schema;
    if (!optional) required.push(key);
  }
  return { type: 'object', properties, ...(required.length ? { required } : {}) };
}
