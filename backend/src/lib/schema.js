/**
 * Extraction output schema.
 *
 * This mirrors the fields already rendered in the frontend
 * (src/components/qp/SectionExtraction.tsx) so the API response can be
 * mapped straight into the UI with no reshaping on the client side.
 *
 * Every field is nullable except a few required identifiers, because a
 * real drawing/RFQ email will never contain 100% of these — the model
 * should return null rather than guess, and the frontend already has
 * "Unknown" / warning-badge handling built in for that (see the `warn`
 * prop usage on <Field> in SectionExtraction.tsx).
 */
export const EXTRACTION_TOOL = {
  name: "record_extraction",
  description:
    "Record structured data extracted from an RFQ email, engineering drawing (PDF), or part photo.",
  input_schema: {
    type: "object",
    properties: {
      customer: {
        type: "object",
        description: "Customer / requester info, usually from an RFQ email, not the drawing itself.",
        properties: {
          company: { type: ["string", "null"] },
          contact: { type: ["string", "null"] },
          email: { type: ["string", "null"] },
          phone: { type: ["string", "null"] },
          address: { type: ["string", "null"] },
          requestDate: { type: ["string", "null"], description: "Date the RFQ/email was sent, ISO 8601 if determinable." },
          requestDueDate: { type: ["string", "null"], description: "Quote due date, if stated. Null if not mentioned." },
          requestSummary: { type: ["string", "null"], description: "1-2 sentence plain summary of what's being requested." },
        },
        required: ["company", "contact", "email", "phone", "address", "requestDate", "requestDueDate", "requestSummary"],
      },
      parts: {
        type: "array",
        description: "One entry per distinct part/drawing found in the document(s).",
        items: {
          type: "object",
          properties: {
            partNumber: { type: ["string", "null"] },
            partName: { type: ["string", "null"] },
            partSummary: {
              type: ["string", "null"],
              description: "Short plain-language summary of the part and the requested coating work, based only on the RFQ/drawing.",
            },
            revision: { type: ["string", "null"] },
            isAssembly: { type: ["boolean", "null"] },
            assemblyConfidence: {
              type: ["string", "null"],
              enum: ["HIGH", "MEDIUM", "LOW", null],
              description: "HIGH if notes explicitly state assembly or multi-item BOM present. LOW if only ambiguous/weak signal (e.g. single balloon callout with no BOM table).",
            },
            quoteTarget: {
              type: ["string", "null"],
              enum: ["ASSEMBLY", "COMPONENTS", "MIXED_SCOPE", null],
              description: "ASSEMBLY if notes specify finish complete assembly or after rivet install. COMPONENTS if coated before assembly. MIXED_SCOPE if some components coated pre-assembly and others post-assembly.",
            },
            isProvisional: {
              type: ["boolean", "null"],
              description: "TRUE if title block was missing on an assembly and provisional fallback was applied to highest-level BOM item.",
            },
            bomItems: {
              type: "array",
              description: "BOM line items preserved separately for reference and analysis. Never merge BOM items into primary quote item.",
              items: {
                type: "object",
                properties: {
                  itemNumber: { type: ["string", "null"] },
                  partNumber: { type: ["string", "null"] },
                  description: { type: ["string", "null"] },
                  quantity: { type: ["number", "null"] },
                  material: { type: ["string", "null"] },
                },
              },
            },
            coatingPresent: {
              type: ["boolean", "null"],
              description: "TRUE if coating spec found (COAT, CARC, POWDER COAT, PAINT, ANODIZE, etc.). FALSE if explicit negation ('NO COATING REQUIRED', 'UNCOATED', 'BARE METAL — NO FINISH').",
            },
            existingCoating: {
              type: ["string", "null"],
              description: "Whether the part already has an existing coating that needs to be considered/removed. 'NOT_SPECIFIED' if the drawing doesn't say.",
            },
            material: { type: ["string", "null"], description: "Base material, e.g. 'Steel', 'Aluminum'. Return 'NOT_SPECIFIED' if not explicitly stated - never guess from geometry." },
            partMark: { type: ["boolean", "null"], description: "Whether the drawing calls for a part mark / ink stamp." },
            partMarkSpec: { type: ["string", "null"], description: "Full part-mark instruction text verbatim if present (format, method, location). 'NOT_SPECIFIED' if absent." },
            prepType: { type: ["string", "null"], description: "Surface prep method called out verbatim, e.g. 'Media blasting'. 'NOT_SPECIFIED' if absent." },
            hasScale: { type: ["boolean", "null"], description: "Whether mill scale / existing scale is present and needs removal. Null if not addressed." },
            quantity: { type: ["number", "null"] },
            dimensions: {
              type: "object",
              description:
                "Raw dimension data read or estimated from the drawing/photo. A SEPARATE deterministic calculation (not you) turns this into surface area - your job here is only to report the underlying numbers accurately, never to do area math yourself.",
              properties: {
                source: {
                  type: ["string", "null"],
                  enum: ["EXPLICIT_CALLOUT", "FLAT_PATTERN_VIEW", "VISUAL_ESTIMATE_FROM_REFERENCE", "NONE", null],
                  description:
                    "EXPLICIT_CALLOUT: dimensions are literally written on the drawing. FLAT_PATTERN_VIEW: a separate unfolded/flat-pattern view with its own dimensions is present (needed for folded sheet metal). VISUAL_ESTIMATE_FROM_REFERENCE: no dimensions are written anywhere, but a known-size reference object visible in the image lets you estimate overall proportions. NONE: no dimensions and no usable reference object at all.",
                },
                referenceObjectUsed: {
                  type: ["string", "null"],
                  description: "Only when source is VISUAL_ESTIMATE_FROM_REFERENCE: name the reference object and its known size, e.g. '3/16in diameter blind rivet, BOM item 1'. Null otherwise.",
                },
                shapeType: {
                  type: ["string", "null"],
                  enum: ["flat_plate", "cylindrical", "complex_folded", "unknown", null],
                  description:
                    "flat_plate: a single flat sheet, possibly with holes. cylindrical: round tube/rod/pipe. complex_folded: multiple bent/joined faces (brackets, riveted multi-panel assemblies).",
                },
                isHollow: {
                  type: ["boolean", "null"],
                  description:
                    "true when the part is a hollow box/enclosure/tube/weldment (a closed or open shell with an inside surface that will also be coated). false for solid or single-sheet parts. null if you cannot tell.",
                },
                overallLengthIn: { type: ["number", "null"] },
                overallWidthIn: { type: ["number", "null"] },
                overallHeightIn: { type: ["number", "null"], description: "For cylindrical parts, this is the length along the axis." },
                diameterIn: { type: ["number", "null"], description: "For cylindrical/round parts only." },
                holes: {
                  type: "array",
                  description: "Cutouts/holes to subtract from a flat plate's area, only if their size is stated or reliably estimable.",
                  items: {
                    type: "object",
                    properties: {
                      diameterIn: { type: "number" },
                      count: { type: "number" },
                    },
                    required: ["diameterIn", "count"],
                  },
                },
                holeArrays: {
                  type: "array",
                  description:
                    "Repeated hole/slot PATTERNS (perforation, mesh, honeycomb or waveguide arrays) whose inner walls will also be coated or plated. One entry per pattern. Do NOT also list these in `holes`. Estimate count from zone size and pitch when not stated.",
                  items: {
                    type: "object",
                    properties: {
                      diameterIn: { type: "number", description: "Hole diameter in inches." },
                      count: { type: "number", description: "Estimated total number of holes in the pattern." },
                      depthIn: {
                        type: ["number", "null"],
                        description: "Depth of each hole in inches (the material thickness it passes through). null if unknown.",
                      },
                      masked: {
                        type: "boolean",
                        description: "true ONLY if the drawing says these holes are masked, plugged or must not be coated; otherwise false.",
                      },
                    },
                    required: ["diameterIn", "count", "depthIn", "masked"],
                  },
                },
              },
              required: ["source", "referenceObjectUsed", "shapeType", "overallLengthIn", "overallWidthIn", "overallHeightIn", "diameterIn", "holes", "holeArrays", "isHollow"],
            },
            generalShape: {
              type: ["string", "null"],
              description:
                "ONE short plain-English sentence saying what the part is and how its surface area was understood, e.g. 'Box with an outer flange face. The total surface area includes the hollow box and the flange area.'",
            },
            totalSurfaceAreaSqIn: {
              type: "number",
              description: "MANDATORY: Surface area in square inches is REQUIRED for quotation generation. The system must ALWAYS return a surface area value. Returning NULL, UNKNOWN, or empty area values is not allowed under any circumstance. Provide the best possible engineering estimate from visual cues/scale if dimensions are absent.",
            },
            coatingAreaSqIn: { type: ["number", "null"], description: "Surface area that actually receives coating (may be less than total if some faces are masked)." },
            maskingAreaSqIn: { type: ["number", "null"] },
            areaConfidence: {
              type: "string",
              enum: ["HIGH", "MEDIUM-HIGH", "MEDIUM", "LOW-MEDIUM", "LOW"],
              description: "HIGH: Drawing-stated / CAD-derived (90-100%). MEDIUM-HIGH: Dimension-based calculation (70-89%). MEDIUM: Geometry estimation (50-69%). LOW-MEDIUM: BOM-assisted estimation (30-49%). LOW: Visual estimation only (<30%).",
            },
            estimationMethod: {
              type: "string",
              description: "Names which source/step in the Estimation Order was used: Drawing-stated area, CAD-derived area, Dimension-based calculation, Geometry estimation, BOM-assisted estimation, or Visual estimation.",
            },
            reasoningSummary: {
              type: "string",
              description: "Reasoning summary: names which step in Estimation Order was used and why higher-priority methods were unavailable; logs any cross-priority conflicts between notes, finish specs, title block, and email.",
            },
            coatingBom: {
              type: "object",
              description: "Coating bill-of-materials / finish spec, straight from the drawing's FINISH notes verbatim (no paraphrasing).",
              properties: {
                masking: { type: ["string", "null"] },
                mediaBlasting: { type: ["string", "null"] },
                primer: { type: ["string", "null"] },
                prep: { type: ["string", "null"] },
                topcoat: { type: ["string", "null"] },
                color: { type: ["string", "null"] },
                coverage: { type: ["string", "null"] },
                sequencing: { type: ["string", "null"] },
              },
              required: ["masking", "mediaBlasting", "primer", "prep", "topcoat", "color", "coverage", "sequencing"],
            },
            sourceDrawingFile: { type: ["string", "null"], description: "Filename or drawing number this part was extracted from, for traceability." },
            companyName: { type: ["string", "null"], description: "Client / vendor / owning company from the title block, header or proprietary notice." },
            hasDimensions: { type: ["boolean", "null"], description: "True only if dimensions/tolerances are present on the drawing." },
            fileType: { type: ["string", "null"], enum: ["PDF", "CAD_DRAWING", "IMAGE", null] },
            finish: { type: ["string", "null"], description: "Finish as written (e.g. CARC, anodized), or null if not stated." },
            technicalNotes: { type: ["array", "null"], items: { type: "string" }, description: "Process / engineering notes copied from the drawing." },
            dedupKeys: {
              type: ["object", "null"],
              description: "Normalized UPPERCASE keys with all spaces, dashes, dots and special characters removed.",
              properties: {
                cleanPartNumber: { type: ["string", "null"] },
                cleanCompanyName: { type: ["string", "null"] },
                dedupCompositeKey: { type: ["string", "null"], description: "cleanCompanyName + cleanPartNumber" },
              },
            },
            companyName: { type: ["string", "null"], description: "Client / vendor / owning company from the title block, header or proprietary notice." },
            hasDimensions: { type: ["boolean", "null"], description: "True only if dimensions/tolerances are present on the drawing." },
            fileType: { type: ["string", "null"], enum: ["PDF", "CAD_DRAWING", "IMAGE", null] },
            finish: { type: ["string", "null"], description: "Finish as written (e.g. CARC, anodized), or null if not stated." },
            technicalNotes: { type: ["array", "null"], items: { type: "string" }, description: "Process / engineering notes copied from the drawing." },
            dedupKeys: {
              type: ["object", "null"],
              description: "Normalized UPPERCASE keys with all spaces, dashes, dots and special characters removed.",
              properties: {
                cleanPartNumber: { type: ["string", "null"] },
                cleanCompanyName: { type: ["string", "null"] },
                dedupCompositeKey: { type: ["string", "null"], description: "cleanCompanyName + cleanPartNumber" },
              },
            },
          },
          required: [
            "partNumber", "partName", "partSummary", "revision", "isAssembly", "existingCoating",
            "material", "partMark", "partMarkSpec", "prepType", "hasScale",
            "quantity", "dimensions", "generalShape", "totalSurfaceAreaSqIn", "coatingAreaSqIn", "maskingAreaSqIn",
            "areaConfidence", "coatingBom", "sourceDrawingFile",
          ],
        },
      },
      extractionNotes: {
        type: "array",
        items: { type: "string" },
        description: "Short bullet notes about anything ambiguous, missing, or that a human estimator should double check.",
      },
    },
    required: ["customer", "parts", "extractionNotes"],
  },
};
