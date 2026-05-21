import path from 'node:path';
import type { Express, Request, Response } from 'express';
import swaggerJSDoc from 'swagger-jsdoc';
import swaggerUi from 'swagger-ui-express';

const definition: swaggerJSDoc.OAS3Definition = {
  openapi: '3.1.0',
  info: {
    title: 'TypeStack API',
    version: '0.1.0',
    description:
      'Self-hosted font management — REST API.\n\n' +
      'Internal tooling for **Pinnacle Advertising & Marketing Group**.',
    contact: { name: 'Pinnacle Advertising', email: 'ops@pinnacleadvertising.com' },
  },
  components: {
    securitySchemes: {
      bearerAuth: {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
      },
    },
  },
  security: [{ bearerAuth: [] }],
  tags: [
    { name: 'Auth', description: 'Authentication and session management' },
    { name: 'Fonts', description: 'Font catalog browsing, search, preview' },
    { name: 'Collections', description: 'User-curated font sets' },
    { name: 'Activation', description: 'Per-user activation state' },
    { name: 'Integrations', description: 'Adobe Fonts and Google Fonts sync' },
    { name: 'Admin', description: 'Admin-only management' },
    { name: 'Updates', description: 'Desktop client auto-update channel' },
  ],
};

const DEFAULT_APIS = [
  path.resolve(__dirname, '../routes/*.ts'),
  path.resolve(__dirname, '../routes/*.js'),
  path.resolve(__dirname, '../controllers/*.ts'),
  path.resolve(__dirname, '../controllers/*.js'),
];

// Pinnacle Advertising brand CSS overlay — restyles Swagger UI to match the
// Poppins/red/black brand kit used throughout the rest of TypeStack.
const BRAND_CSS = `
  @import url('https://fonts.googleapis.com/css2?family=Poppins:wght@300;400;500;600;700&display=swap');

  :root {
    --pnc-red: #EA0029;
    --pnc-red-dark: #BC0021;
    --pnc-black: #0A0A0A;
    --gray-50:  #F8F8F8;
    --gray-100: #F0F0F0;
    --gray-200: #E0E0E0;
    --gray-400: #A0A0A0;
    --gray-500: #787878;
    --gray-700: #383838;
    --gray-900: #141414;
  }

  body, .swagger-ui, .swagger-ui * {
    font-family: "Poppins", ui-sans-serif, system-ui, -apple-system, sans-serif !important;
  }
  .swagger-ui .info .title,
  .swagger-ui .info h1, .swagger-ui .info h2, .swagger-ui .info h3 {
    color: var(--pnc-black);
    letter-spacing: -0.01em;
  }

  /* Hide the default Swagger topbar; replace with a brand bar via ::before. */
  .swagger-ui .topbar { display: none; }
  body::before {
    content: "TypeStack API · Pinnacle Advertising";
    display: block;
    padding: 18px 32px 16px;
    font: 600 14px/1 "Poppins", system-ui, sans-serif;
    letter-spacing: 0.15em;
    text-transform: uppercase;
    color: var(--pnc-black);
    background: #FFFFFF;
    border-bottom: 1px solid var(--gray-200);
    position: relative;
  }
  body::after {
    content: "";
    display: block;
    position: absolute;
    top: 14px;
    left: 32px;
    width: 30px;
    height: 2px;
    background: var(--pnc-red);
  }

  /* Method badge colors → brand palette. */
  .swagger-ui .opblock.opblock-get .opblock-summary-method     { background: var(--pnc-black); }
  .swagger-ui .opblock.opblock-post .opblock-summary-method    { background: var(--pnc-red); }
  .swagger-ui .opblock.opblock-put .opblock-summary-method     { background: var(--pnc-red-dark); }
  .swagger-ui .opblock.opblock-delete .opblock-summary-method  { background: var(--gray-900); }
  .swagger-ui .opblock.opblock-patch .opblock-summary-method   { background: var(--gray-700); }

  /* Primary action buttons (Try it out / Execute / Authorize). */
  .swagger-ui .btn.execute,
  .swagger-ui .btn.authorize,
  .swagger-ui .btn.try-out__btn,
  .swagger-ui .auth-btn-wrapper .btn-done {
    background: var(--pnc-red) !important;
    border-color: var(--pnc-red) !important;
    color: #fff !important;
    border-radius: 4px;
    font-weight: 600;
    letter-spacing: 0.02em;
  }
  .swagger-ui .btn.execute:hover,
  .swagger-ui .btn.authorize:hover {
    background: var(--pnc-red-dark) !important;
    border-color: var(--pnc-red-dark) !important;
  }

  /* Authorize button outline → red. */
  .swagger-ui .auth-wrapper .authorize svg { fill: #fff; }

  /* Cancel / clear → neutral. */
  .swagger-ui .btn.cancel { color: var(--gray-700); border-color: var(--gray-300); }

  /* Tighten radii to match the brand scale (max 16px). */
  .swagger-ui .opblock,
  .swagger-ui .opblock-tag,
  .swagger-ui .response-col_description__inner div.markdown,
  .swagger-ui .responses-inner,
  .swagger-ui .opblock-body pre.example,
  .swagger-ui .model-container { border-radius: 8px; }
  .swagger-ui .btn { border-radius: 4px; }

  /* Subtle shadows in the brand style. */
  .swagger-ui .opblock { box-shadow: 0 1px 2px rgba(10,10,10,0.05); }

  /* Tag headings — uppercase eyebrow style. */
  .swagger-ui .opblock-tag {
    border-bottom: 1px solid var(--gray-200);
    padding: 16px 20px;
  }
  .swagger-ui .opblock-tag a.nostyle,
  .swagger-ui .opblock-tag-section h3,
  .swagger-ui .opblock-tag .opblock-tag-section h3 {
    font-weight: 600 !important;
    text-transform: uppercase;
    letter-spacing: 0.15em;
    font-size: 12px;
    color: var(--pnc-black) !important;
  }

  /* Code blocks, parameters, schema text — readable, brand-aware. */
  .swagger-ui input[type="text"],
  .swagger-ui textarea {
    border: 1px solid var(--gray-300);
    border-radius: 4px;
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace !important;
  }
  .swagger-ui input[type="text"]:focus,
  .swagger-ui textarea:focus {
    border-color: var(--pnc-red);
    box-shadow: 0 0 0 3px rgba(234,0,41,0.18);
    outline: none;
  }

  /* Body background — keep light per brand defaults. */
  .swagger-ui, .swagger-ui .info { background: #fff; }
`;

// Minimal red-square favicon as inline SVG — uses Pinnacle Red so the browser
// tab matches the rest of the brand.
const BRAND_FAVICON =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<rect width="64" height="64" rx="12" fill="#0A0A0A"/>' +
      '<text x="32" y="40" font-size="40" font-family="Poppins, Arial, sans-serif" font-weight="700" ' +
      'text-anchor="middle" fill="#EA0029">A</text>' +
      '</svg>',
  );

export function mountSwagger(app: Express, apis: string[] = DEFAULT_APIS): void {
  const spec = swaggerJSDoc({ definition, apis });
  app.use(
    '/api/docs',
    swaggerUi.serve,
    swaggerUi.setup(spec, {
      explorer: true,
      customSiteTitle: 'TypeStack API · Pinnacle',
      customfavIcon: BRAND_FAVICON,
      customCss: BRAND_CSS,
    }),
  );
  app.get('/api/openapi.json', (_req: Request, res: Response) => {
    res.json(spec);
  });
}
