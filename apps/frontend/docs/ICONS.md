# Icon library — sources & licensing

The component library includes generic symbols and technology glyphs. The registry
(`src/icons/techIcons.ts`) distinguishes tintable glyphs from original
service artwork.

## Official full-color artwork

- The `aws-*` service tiles come from the [AWS Architecture Icons July 2026 package](https://aws.amazon.com/architecture/icons/). AWS makes these assets available for architecture diagrams. The original colors and artwork are preserved. EventBridge, RDS, Aurora, Lambda, EC2, SQS, SNS, CloudWatch, Step Functions, and Elastic Load Balancing use the package's 64-unit SVG variants. Existing abstract glyphs keep their original IDs.
- Agones uses the [official project icon](https://github.com/agones-dev/agones/blob/main/site/assets/icons/logo.svg) from the Apache-2.0 project. OpenTelemetry uses the [CNCF color icon](https://github.com/cncf/artwork/blob/main/projects/opentelemetry/icon/color/opentelemetry-icon-color.svg) subject to the [CNCF artwork and trademark terms](https://github.com/cncf/artwork/blob/main/LICENSE.md).

These icons identify the technologies depicted. Their respective marks are
not relicensed with FlowDraw. SVG art is bundled locally. Normalization
fits the source viewBox inside the library's canvas dimensions, without
changing the artwork. `mode: "original"` retains the supplied colors when a
user changes an element's stroke. SVG export embeds these icons as SVG data
images to keep gradient IDs independent, including repeated instances.

## Brand icons — Simple Icons (CC0 1.0 Universal)

27 brand marks are vendored from **Simple Icons v15.22.0** under
`src/assets/tech-icons/*.svg`:

> Simple Icons dedicates its icon collection to the public domain under
> [CC0 1.0 Universal](https://creativecommons.org/publicdomain/zero/1.0/).
> Fetched once via `npm pack simple-icons@15`; the package is NOT a runtime
> dependency — the SVGs are vendored so the app renders offline.

Covered brands: Google Cloud, PostgreSQL, MySQL, MongoDB, Redis,
Elasticsearch, Cassandra, SQLite, Docker, Kubernetes, NGINX, Envoy,
Prometheus, Grafana, Terraform, Cloudflare, Kafka, RabbitMQ, Google Pub/Sub,
Node.js, React, Next.js, Python, OpenJDK (Java), Go, Spring Boot, Express.

`mode: "fill"` — single-path glyphs tinted with the element's stroke color
(the brand hex is applied as the default stroke at creation; users can
recolor). Brand colors are suggestive defaults, not trademark claims.

## Not covered by Simple Icons — original artwork

The legacy AWS, Azure, S3, DynamoDB, SQS, SNS, and load balancer entries
use abstract artwork, as do the generic and AI entries.
These glyphs are **original FlowDraw line icons** (24×24 grid,
2px round stroke, `currentColor`), drawn for this project and licensed with
the app:

`aws, azure, s3, dynamodb, sqs, sns, load-balancer, api-gateway, firewall,
dns, cdn, event-bus, llm, embedding, vector-db, ai-agent, mcp-server,
retrieval, client, browser, mobile, microservice, worker, external,
deploy-box`. The generic palette also includes `database` (cylinder),
`cache`, `message-queue`, `object-storage`, and `server`.

They are deliberately abstract (no copied logos). AWS/Azure are distinguished
by the registry name, default label, and aliases — the glyph is a neutral
cloud/pane mark.

## Stable identity

`TechIconDef.id` is the serializable identity stored on
`IconElement.icon`. It must never be renamed or reused for another
technology; renaming breaks saved diagrams. To add an icon:

1. Drop the 24×24 SVG into `src/assets/tech-icons/<id>.svg`
   (fill-based brand → `mode: "fill"`; stroked original → `mode: "stroke"`
   with `stroke="currentColor"` and no duplicate stroke attributes).
2. Add a `DefInput` entry with `id`, `name`, `aliases`, `category`.
3. Extend the coverage test in `techIcons.test.ts`.

## Rendering notes

- Canvas: glyphs decode from tinted data URLs through a shared
  `HTMLImageElement` cache (`iconImageCache.ts`), aspect-fit into the
  element's glyph box, with a dashed placeholder while decoding. Colors come
  from the element stroke, so icons stay legible on light and dark
  backgrounds.
- The editor canvas scales its backing bitmap to the display's pixel density.
  Pointer coordinates and layout stay in CSS pixels.
- SVG export inlines the raw (tinted) SVG markup — full fidelity, no raster.
- Unknown `icon` ids render a dashed placeholder; old diagrams never break.
