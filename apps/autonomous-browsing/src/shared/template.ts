const TEMPLATE = /\{\{(\w+)\}\}/g

// Own text values only: "{{constructor}}" must not fill in Object's constructor.
export function ownText(values: Record<string, string>, key: string): string | undefined {
  if (!Object.hasOwn(values, key)) return undefined
  const value = values[key]
  return typeof value === 'string' ? value : undefined
}

export function fillTemplate(value: string, values: Record<string, string>): string {
  return value.replace(TEMPLATE, (_, key: string) => ownText(values, key) ?? '')
}
