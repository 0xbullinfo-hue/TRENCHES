import React from 'react';

/**
 * Safely serializes Schema.org JSON-LD into a server-rendered script tag,
 * escaping HTML `<` characters to prevent inline script breakout.
 */
export function JsonLd({ data }: { data: Record<string, unknown> }) {
  const safeJson = JSON.stringify(data).replace(/</g, '\\u003c');
  return (
    <script
      type="application/ld+json"
      dangerouslySetInnerHTML={{ __html: safeJson }}
    />
  );
}
