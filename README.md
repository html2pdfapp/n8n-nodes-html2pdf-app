# n8n-nodes-html2pdf-app

This is an n8n community node for [HTML2PDF.app](https://html2pdf.app/), an API that converts HTML, web pages and reusable templates to PDF. Pages are rendered in headless Chromium, so CSS, JavaScript and web fonts work as they do in a browser.

[n8n](https://n8n.io/) is a [fair-code licensed](https://docs.n8n.io/sustainable-use-license/) workflow automation platform.

[Installation](#installation) · [Credentials](#credentials) · [Operations](#operations) · [PDF options](#pdf-options) · [Examples](#examples) · [Troubleshooting](#troubleshooting) · [Limitations](#limitations) · [Development](#development) · [Resources](#resources) · [License](#license)

## Installation

This node is verified by n8n, so you can install it on n8n Cloud and on self-hosted n8n without leaving the editor. You need to be an owner or admin.

1. Open a workflow that already has a trigger, and click the plus after a node. The panel for the first step only lists triggers.
2. Search for **html2pdf.app** and pick **HTML2PDF.app**.
3. Click **Install node**.

If the node doesn't show up on a self-hosted n8n, follow the [installation guide](https://docs.n8n.io/integrations/community-nodes/installation/) in the n8n documentation and use the package name `n8n-nodes-html2pdf-app`.

## Credentials

1. [Create an HTML2PDF.app account](https://html2pdf.app/). The API key is sent to you after registration and is also on the API Keys page of the dashboard.
2. In n8n, create a credential of the type **HTML2PDF.app API** and paste the key.

n8n sends the key in the `X-API-Key` header. The API has no separate endpoint for checking a key, so the credential test sends a generation request without any input. A bad key is reported; for a good one the API turns the request down for its missing input, and no PDF is generated.

## Operations

| Operation | Input |
|---|---|
| **Generate PDF From HTML** | HTML markup, up to 5 MB |
| **Generate PDF From URL** | The address of a publicly reachable page |
| **Generate PDF From Template** | A template ID, a version and JSON data |

Every operation runs once per incoming item and adds the PDF as a binary file:

- **File Name** defaults to `document.pdf`. The extension is added if it is missing.
- **Put Output File in Field** defaults to `data`, the field most nodes read files from.

The JSON data and other files of the incoming item are kept.

### Why use templates

With **Generate PDF From HTML**, the document's markup lives in the workflow. With a template, it lives in HTML2PDF.app and the workflow only sends data:

- **Design and logic change separately.** Someone can edit the layout without opening the workflow, and the workflow can change without touching the layout.
- **Several workflows can share one design.** There is one copy to update.
- **Versions make changes safe.** You can test a new version by its number, make it live when it is ready, and go back if needed.
- **Workflows stay readable.** Loops, conditions and number or date formatting are in the template, which uses [Handlebars](https://html2pdf.app/documentation/) placeholders.

### Template version

| Option | Uses |
|---|---|
| **Live** (default) | The version marked as live in the dashboard |
| **Current** | The template as last saved, including changes that are not live yet |
| **Specific Version** | Always the version with the given number |

> [!IMPORTANT]
> A new template has no live version yet, so **Live** fails with "The template is empty or has no live version". Choose **Current**, or create a version in the dashboard first. The first version goes live automatically.

The template ID is on the template's card in the dashboard. Enter it without a version suffix such as `:live`.

## PDF options

Options are only sent if you add them. For a template, each one overrides the setting saved with the template.

| Option | API parameter | Notes |
|---|---|---|
| CSS Media Type | `media` | `screen` (API default) or `print` |
| Custom CSS | `css` | Added after the page's own styles, up to 100 KB |
| Header HTML, Footer HTML | `headerTemplate`, `footerTemplate` | Elements with the class `date`, `title`, `url`, `pageNumber` or `totalPages` are filled in. Needs a large enough margin |
| Landscape | `landscape` | |
| Lazy Loading | `lazyLoad` | Scrolls through the page before rendering |
| Margin Top, Right, Bottom, Left | `marginTop`, … | Pixels |
| Page Format | `format` | A0–A6, Letter, Legal, Tabloid or Ledger |
| Page Width, Page Height | `width`, `height` | Pixels, set together |
| Print Background | `printBackground` | On by default in the API |
| Rendering Delay | `waitFor` | 0–10 seconds |
| Scale | `scale` | 0.1–2 |
| Single Page | `singlePage` | One page as tall as the content |
| User Password | `userPassword` | Turns on encryption |
| Owner Password, Permissions | `ownerPassword`, `permissions` | Used together with the user password |

## Examples

### PDF from HTML

1. Add the node and choose **Generate PDF From HTML**.
2. Set **HTML** to an expression:

   ```html
   <h1>Order {{ $json.orderId }}</h1>
   <p>Thank you, {{ $json.customer.name }}.</p>
   ```

3. Set **File Name** to `order-{{ $json.orderId }}.pdf`.

n8n inserts values into the HTML as they are. Escape them first if they come from people you do not trust, or use a template, where `{{name}}` is escaped for you.

### PDF from a template

Save this as a template in HTML2PDF.app:

```html
<h1>Invoice {{number}}</h1>
<p>{{customer.name}}, due {{formatDate dueDate}}</p>
<table>
  {{#each items}}
  <tr>
    <td>{{description}}</td>
    <td>{{formatCurrency (multiply quantity price) "USD"}}</td>
  </tr>
  {{/each}}
</table>
```

Choose **Generate PDF From Template**, enter the template ID, set **Template Version** to **Current** and set **Template Data** to:

```json
{
  "number": "INV-42",
  "customer": { "name": "Jane Smith" },
  "dueDate": "2026-12-31",
  "items": [
    { "description": "Website design", "quantity": 1, "price": 2400 },
    { "description": "Consulting", "quantity": 8, "price": 150 }
  ]
}
```

Send plain numbers and dates and let the template format them.

### Incoming n8n data as template data

If the incoming item already has the fields the template expects, switch **Template Data** to an expression:

```
{{ $json }}
```

To send only some fields, or rename them, build an object in the expression:

```
{{ { number: $json.invoice_no, customer: $json.client, items: $json.lines } }}
```

Prefer this to placing expressions inside JSON text, such as `{ "name": "{{ $json.name }}" }`. That breaks as soon as a value contains a quote or a line break.

### Send the PDF by email

1. Connect a **Send Email** or **Gmail** node after this node.
2. Enter the binary field name, `data`, in its attachments option.

Google Drive, Amazon S3 and Respond to Webhook read the file from the same field. No conversion is needed.

## Troubleshooting

| Status | Meaning |
|---|---|
| 400 | The page could not be rendered, or a parameter is not valid. The message from the API says which |
| 401 | The API key is missing or not valid |
| 403 | A limit of your plan has been reached |
| 404 | The template or its version is not in the account of the API key |
| 409 | The template is empty or has no live version. For a new template, set **Template Version** to **Current** |
| 422 | The template could not be filled with the data |

To keep a workflow running when one item fails, set **On Error** in the node's settings. The failed item then carries the message in its `error` field.

Be careful with **Retry On Fail**: each attempt is a new request, and one that timed out may already have used a credit. The node itself never repeats a request.

## Limitations

- Templates cannot be picked from a list, because the API has no endpoint for listing them.
- Asynchronous generation (`callBackUrl`) is not supported, because it returns no file to the workflow.
- The node waits up to 120 seconds for a PDF.
- When the node is used as an AI agent tool, the agent may not be able to read the binary file it returns.

## Development

You need a [Node.js](https://nodejs.org/) version supported by n8n, and Docker or Podman for the development server.

```bash
npm install
npm run dev       # n8n with this node on http://localhost:5678, reloads on changes
npm run lint      # n8n's community node checks
npm run build     # compile to dist
npm test          # build, then run the tests
```

The tests replace the HTTP request, so they need no API key and use no credits.

Releases are published by [`publish.yml`](.github/workflows/publish.yml) with npm provenance when a version tag is pushed. `npm run release` creates the tag.

## Resources

- [HTML2PDF.app](https://html2pdf.app/)
- [API documentation](https://html2pdf.app/documentation/)
- [Ready-made templates](https://html2pdf.app/templates/)
- [n8n community nodes documentation](https://docs.n8n.io/integrations/#community-nodes)

## License

[MIT](LICENSE)
