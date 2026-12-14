import type { RateOverrides, RateUnit } from "@/lib/rates";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Label } from "@/components/ui/label";
import { useEffect, useRef, useState } from "react";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { DuplicateDrawingDialog, type DuplicateMatch } from "./DuplicateDrawingDialog";
import { FileText, Upload, X, ArrowRight, Eye, RefreshCw, Sparkles } from "lucide-react";
import type { QuoteRecord } from "./QuoteHistoryDialog";
import { getLocalQuotes } from "@/lib/localQuoteStore";
import { useBusinessUnits } from "@/lib/businessUnits";

function apiBase() {
  return (
    import.meta.env["VITE_EXTRACTION_API_URL"] ||
    (typeof window !== "undefined" &&
    (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
      ? "http://localhost:4000"
      : "https://quote-craft-pilot.onrender.com")
  ).replace(/\/$/, "");
}

const emailBody = `Hi,
Could we please get pricing for the attached items? The qty will be 6 each.
Thanks,
John
ABC Company
714-555-1212`;

export type PoLine = {
  lineNumber: number | null;
  partNumber: string | null;
  description: string | null;
  quantity: number | null;
  unitPrice: number | null;
  poNumber?: string | null;
};

export type PurchaseOrderData = {
  fileNames: string[];
  /** "SCOPE_OF_WORK" when the uploaded document is a customer SOW rather than a PO. */
  documentType?: "PURCHASE_ORDER" | "SCOPE_OF_WORK" | "OTHER" | undefined;
  documentTitle?: string | null | undefined;
  finishProcess?: string | null | undefined;
  declaredPartCount?: number | null | undefined;
  certificateRequired?: boolean | null | undefined;
  firstArticleRequired?: boolean | null | undefined;
  customerName: string | null;
  poNumber: string | null;
  poDate: string | null;
  lines: PoLine[];
  hasPricing: boolean;
};

export type ExtractionPart = {
  partNumber: string | null;
  partName: string | null;
  partSummary: string | null;
  revision: string | null;
  isAssembly: boolean | null;
  assemblyConfidence: "HIGH" | "MEDIUM" | "LOW" | null;
  quoteTarget: "ASSEMBLY" | "COMPONENTS" | "MIXED_SCOPE" | null;
  isProvisional: boolean | null;
  coatingPresent: boolean | null;
  existingCoating: string | null;
  material: string | null;
  partMark: boolean | null;
  partMarkSpec: string | null;
  prepType: string | null;
  hasScale: boolean | null;
  quantity: number | null;
  dimensions: {
    source:
      "EXPLICIT_CALLOUT" | "FLAT_PATTERN_VIEW" | "VISUAL_ESTIMATE_FROM_REFERENCE" | "NONE" | null;
    referenceObjectUsed: string | null;
    shapeType: "flat_plate" | "cylindrical" | "complex_folded" | "unknown" | null;
    overallLengthIn: number | null;
    overallWidthIn: number | null;
    overallHeightIn: number | null;
    diameterIn: number | null;
    holes: Array<{ diameterIn: number; count: number }>;
    isHollow?: boolean | null;
  } | null;
  /** One-line plain-English description of the part and what its area includes. */
  generalShape?: string | null;
  /** AI-derived area kept aside while the estimator overrides it, so it can be restored. */
  aiArea?: {
    totalSurfaceAreaSqIn: number;
    coatingAreaSqIn: number | null;
    areaConfidence: "HIGH" | "MEDIUM-HIGH" | "MEDIUM" | "LOW-MEDIUM" | "LOW";
    estimationMethod: string | null;
    reasoningSummary: string | null;
    areaSource?: "drawing" | "cad" | "sow_estimate" | "manual" | "none" | null;
  } | null;
  totalSurfaceAreaSqIn: number;
  coatingAreaSqIn: number | null;
  maskingAreaSqIn: number | null;
  areaConfidence: "HIGH" | "MEDIUM-HIGH" | "MEDIUM" | "LOW-MEDIUM" | "LOW";
  estimationMethod: string | null;
  reasoningSummary: string | null;
  bomItems?: Array<{
    itemNumber: string | null;
    partNumber: string | null;
    description: string | null;
    quantity: number | null;
    material: string | null;
  }> | null;
  coatingBom: Record<string, string | null>;
  sourceDrawingFile: string | null;
  /** Matching purchase-order line, if a PO was uploaded. */
  poLine?: PoLine | undefined;
  /** True when the part came from a PO line with no drawing. */
  noDrawing?: boolean | undefined;
  /** Which sales order / PO line the chosen price came from. */
  priceRef?: string | undefined;
  /** Set when the operator chose to reuse the last confirmed Odoo price for this customer + part. */
  priceSource?: "PO" | "PRICELIST" | "HISTORY" | "QP_ESTIMATE" | "LAST_QUOTED" | undefined;
  priceOverrideUnit?: number | undefined;
  /** True once the operator picked a price source by hand (so the automatic default stops overriding it). */
  priceSourceManual?: boolean | undefined;
  /** This part's own coating / masking rate ($ per square inch), set by hand. Wins over the quote-wide rates. */
  rateOverride?: { coatingPerSqIn?: number | undefined; maskingPerSqIn?: number | undefined } | undefined;
  /** Where the surface area came from: drawing, CAD model, scope-of-work estimate, manual entry or unknown. */
  areaSource?: "drawing" | "cad" | "sow_estimate" | "manual" | "none" | undefined;
  /** Why the area could not be determined (shown instead of a bare "Unknown"). */
  areaUnknownReason?: string | undefined;
  /** SOW size converted to inches (used to recompute area when the bent-factor changes). */
  sowDimensions?:
    | { lengthIn: number; widthIn: number; thicknessIn?: number | null; printed?: string }
    | undefined;
  sowFlatAreaSqIn?: number | undefined;
  /** Multiplier for formed flanges / bends on top of the flat 2-face area. */
  bentFactor?: number | undefined;
  /** True when this part's bent-factor / area was set by hand and must ignore the global factor. */
  bentFactorOverride?: boolean | undefined;
  /** "SOW" when the part's specification came from a customer scope of work. */
  specSource?: "SOW" | undefined;
  quantityAssumed?: boolean | undefined;
  packagingNote?: string | undefined;
};

export type ExtractionResult = {
  customer: Record<string, string | null>;
  parts: ExtractionPart[];
  extractionNotes: string[];
  /** SHA-256 of the uploaded PDF(s); lets us recognise the same drawing uploaded again. */
  pdfHash?: string | undefined;
  sourceFile?: string | undefined;
  /** Purchase order lines read from uploaded POs (unit prices only when the PO lists them). */
  purchaseOrder?: PurchaseOrderData | undefined;
  /** Decision taken in the duplicate-PDF popup, if any. */
  duplicateAction?: "revision" | "new" | null | undefined;
  /** Quote-wide coating / masking / chem film rates typed in by the operator ($ per square inch). */
  rateOverrides?: RateOverrides | undefined;
  /** Unit the rates are shown in (default SF). */
  rateUnit?: RateUnit | undefined;
  /** The RFQ email text (and quoter notes) the quote was extracted from. Text only; kept so it can be attached to Odoo later. */
  rfqEmailText?: string | undefined;
};

export type ModelOption = {
  id: string;
  name: string;
  description?: string;
  isDefault?: boolean;
};

const DEFAULT_MODELS: ModelOption[] = [
  {
    id: "~google/gemini-flash-latest",
    name: "Gemini Flash (latest)",
    description: "Default • Fast, high-throughput multimodal parsing",
    isDefault: true,
  },
  {
    id: "~anthropic/claude-sonnet-latest",
    name: "Claude Sonnet (latest)",
    description: "Precision blueprint & engineering drawing extraction",
    isDefault: false,
  },
  {
    id: "~anthropic/claude-opus-latest",
    name: "Claude Opus (latest)",
    description: "Highest accuracy for complex multi-part drawings",
    isDefault: false,
  },
  {
    id: "~google/gemini-pro-latest",
    name: "Gemini Pro (latest)",
    description: "Deep reasoning on dense, multi-page drawings",
    isDefault: false,
  },
  {
    id: "~openai/gpt-mini-latest",
    name: "GPT Mini (latest)",
    description: "Low cost, vision + PDF + structured output",
    isDefault: false,
  },
  {
    id: "~openai/gpt-latest",
    name: "GPT (latest)",
    description: "Strong general vision & structured output (higher cost)",
    isDefault: false,
  },
];

type DuplicateInfo = {
  quoteNumber: string;
  customerName: string;
  quoteId?: number | string;
  revisionCount?: number;
  matches?: DuplicateMatch[];
};

// Builds the duplicate-dialog data from the backend response (all quotes made from this PDF).
function toDuplicateInfo(data: any): DuplicateInfo {
  const list: any[] =
    Array.isArray(data?.quotes) && data.quotes.length
      ? data.quotes
      : data?.quote
        ? [data.quote]
        : [];
  const latest = list[0] ?? data?.quote;
  return {
    quoteNumber: data?.quoteNumber || latest?.draftSequenceId || "-",
    customerName: data?.customerName || latest?.customerName || "-",
    quoteId: latest?.id,
    revisionCount: latest?.revisionCount || 1,
    matches: list.map((q) => ({
      id: q.id,
      quoteNumber: q.draftSequenceId || q.quoteNumber,
      customerName: q.customerName,
      status: q.status,
      odooSequenceId: q.odooSequenceId,
      createdAt: q.createdAt,
      revisionCount: q.revisionCount,
    })),
  };
}

export function SectionInput({
  onRun,
  currentDraftId,
  businessUnit = "OC Custom Coating",
  onBusinessUnitChange,
  onViewQuote,
  onDuplicateDecision,
}: {
  onDuplicateDecision?: (decision: { action: "revision" | "new"; quoteNumber?: string }) => void;
  onViewQuote?: (quote: QuoteRecord, payload: ExtractionResult) => void;
  onRun: (
    extraction: ExtractionResult,
    files: File[],
    duplicateAction?: "revision" | "new" | null,
    poFiles?: File[],
  ) => void;
  currentDraftId?: string;
  businessUnit?: string;
  onBusinessUnitChange?: (bu: string) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadedFiles, setUploadedFiles] = useState<File[]>([]);
  // Purchase orders / order details (optional; drawings are not needed for repeat orders).
  const [poFiles, setPoFiles] = useState<File[]>([]);
  const poInputRef = useRef<HTMLInputElement>(null);
  const [isPoDragging, setIsPoDragging] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [emailText, setEmailText] = useState(emailBody);
  // Optional extra details (e.g. a Cerakote BOM) for drawings / CAD files that don't carry them.
  const [notesText, setNotesText] = useState("");
  const [models, setModels] = useState<ModelOption[]>(DEFAULT_MODELS);
  const [selectedModel, setSelectedModel] = useState("~google/gemini-flash-latest");
  const [selectedBU, setSelectedBU] = useState(businessUnit || "OC Custom Coating");
  const [isExtracting, setIsExtracting] = useState(false);
  const [isLoadingModels, setIsLoadingModels] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Duplicate Warning Modal State (REQ-003, REQ-004)
  const [duplicateModalOpen, setDuplicateModalOpen] = useState(false);
  const [duplicateData, setDuplicateData] = useState<DuplicateInfo | null>(null);
  // Decision taken in the duplicate popup. Choosing an option NEVER starts extraction: the operator
  // still picks the business unit and presses "RUN Extraction" themselves.
  const [duplicateDecision, setDuplicateDecision] = useState<{
    action: "revision" | "new";
    bu: string;
    quoteNumber: string;
  } | null>(null);
  const activeDecision =
    duplicateDecision && duplicateDecision.bu === selectedBU ? duplicateDecision : null;
  const businessUnits = useBusinessUnits(selectedBU);

  // Fetch dynamic models from OpenRouter endpoint on mount
  useEffect(() => {
    let cancelled = false;
    const fetchModels = async () => {
      setIsLoadingModels(true);
      try {
        const apiUrl = (
          import.meta.env["VITE_EXTRACTION_API_URL"] ||
          (typeof window !== "undefined" &&
          (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
            ? "http://localhost:4000"
            : "https://quote-craft-pilot.onrender.com")
        ).replace(/\/$/, "");

        const res = await fetch(`${apiUrl}/api/models`);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data?.models) && data.models.length > 0 && !cancelled) {
            setModels(data.models);
            const exists = data.models.some((m: ModelOption) => m.id === selectedModel);
            if (!exists) {
              const def =
                data.models.find((m: ModelOption) => m.isDefault)?.id || data.models[0].id;
              setSelectedModel(def);
            }
          }
        }
      } catch (err) {
        console.warn("Could not fetch models dynamically, using defaults:", err);
      } finally {
        if (!cancelled) setIsLoadingModels(false);
      }
    };

    fetchModels();
    return () => {
      cancelled = true;
    };
  }, []);

  const sha256Hex = async (file: File) => {
    const buffer = await file.arrayBuffer();
    const digest = await crypto.subtle.digest("SHA-256", buffer);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  };

  // One file keeps its plain SHA-256 (so earlier quotes still match); several files are
  // combined order-independently so the same set of PDFs always gives the same hash.
  const computePdfHash = async (files: File[]) => {
    if (!files.length) return null;
    const hashes = await Promise.all(files.map(sha256Hex));
    if (hashes.length === 1) return hashes[0] ?? null;
    const combined = new TextEncoder().encode([...hashes].sort().join("|"));
    const digest = await crypto.subtle.digest("SHA-256", combined);
    return Array.from(new Uint8Array(digest))
      .map((byte) => byte.toString(16).padStart(2, "0"))
      .join("");
  };

  const addFiles = async (selectedFiles: FileList | File[]) => {
    const isStep = (file: File) => /\.(step|stp)$/i.test(file.name);
    const incoming = Array.from(selectedFiles);
    const validFiles = incoming.filter((file) =>
      isStep(file)
        ? file.size <= 50 * 1024 * 1024
        : ["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(file.type) &&
          file.size <= 20 * 1024 * 1024,
    );
    if (validFiles.length < incoming.length) {
      setError(
        "Some files were skipped. Supported: PDF, PNG, JPEG, WEBP (max 20 MB) and STEP/STP (max 50 MB).",
      );
    }
    const newFiles = [...uploadedFiles, ...validFiles].slice(0, 10);
    setUploadedFiles(newFiles);
    setDuplicateDecision(null);

    // Pre-check duplicate on file upload
    if (newFiles.length > 0) {
      try {
        const hash = await computePdfHash(newFiles);
        if (hash) {
          const apiUrl = (
            import.meta.env["VITE_EXTRACTION_API_URL"] ||
            (typeof window !== "undefined" &&
            (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
              ? "http://localhost:4000"
              : "https://quote-craft-pilot.onrender.com")
          ).replace(/\/$/, "");

          const res = await fetch(`${apiUrl}/api/quotes/duplicate-check`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              pdfHash: hash,
              sourceFile: newFiles[0]?.name,
              businessUnit: selectedBU,
            }),
          });
          if (res.ok) {
            const data = await res.json();
            if (data.duplicate) {
              setDuplicateData(toDuplicateInfo(data));
              setDuplicateModalOpen(true);
            }
          }
        }
      } catch (err) {
        console.warn("Pre-upload duplicate check failed:", err);
      }
    }
  };

  const addPoFiles = (selected: FileList | File[]) => {
    const incoming = Array.from(selected);
    // Spreadsheets are recognised by extension: browsers report inconsistent (or empty) MIME types for them.
    const isSheet = (f: File) => /\.(xlsx|xls|xlsm|csv)$/i.test(f.name);
    const valid = incoming.filter(
      (f) =>
        (isSheet(f) ||
          ["application/pdf", "image/png", "image/jpeg", "image/webp"].includes(f.type)) &&
        f.size <= 20 * 1024 * 1024,
    );
    if (valid.length < incoming.length) {
      setError(
        "Some purchase order files were skipped. Supported: PDF, PNG, JPEG, WEBP, Excel (.xlsx/.xls) and CSV (max 20 MB).",
      );
    }
    setPoFiles((current) => [...current, ...valid].slice(0, 5));
  };

  const openFile = (file: File) => {
    window.open(URL.createObjectURL(file), "_blank", "noopener,noreferrer");
  };

  const executeExtraction = async () => {
    setError(null);
    setIsExtracting(true);
    try {
      const apiUrl = apiBase();
      const pdfHash = await computePdfHash(uploadedFiles);
      const sourceFile = uploadedFiles[0]?.name || poFiles[0]?.name || "unknown.pdf";

      // 1. Duplicate check BEFORE spending an extraction. It looks only at quotes the operator committed
      //    (saved draft / exported / synced) in the business unit selected right now.
      if (pdfHash && !activeDecision) {
        const duplicateResponse = await fetch(`${apiUrl}/api/quotes/duplicate-check`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ pdfHash, businessUnit: selectedBU, sourceFile }),
        });
        if (duplicateResponse.ok) {
          const duplicatePayload = await duplicateResponse.json();
          if (duplicatePayload.duplicate) {
            setDuplicateData(toDuplicateInfo(duplicatePayload));
            setDuplicateModalOpen(true);
            return;
          }
        }
      }

      // 2. Extract. Nothing is saved here: a quote is only stored when it is saved as a draft,
      //    exported or synced, so merely extracting never uses up a quote number.
      const formData = new FormData();
      uploadedFiles.forEach((file) => formData.append("files", file));
      poFiles.forEach((file) => formData.append("poFiles", file));
      const combinedText = [
        emailText.trim(),
        notesText.trim()
          ? `ADDITIONAL NOTES FROM THE QUOTER (authoritative, apply to the parts):\n${notesText.trim()}`
          : "",
      ]
        .filter(Boolean)
        .join("\n\n");
      if (combinedText) formData.append("emailText", combinedText);
      formData.append("model", selectedModel);
      const response = await fetch(`${apiUrl}/api/extract`, { method: "POST", body: formData });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.message || "Extraction failed.");

      const extraction: ExtractionResult = {
        ...payload.extraction,
        pdfHash: pdfHash ?? undefined,
        sourceFile,
        duplicateAction: activeDecision?.action ?? null,
        rfqEmailText: combinedText || undefined,
      };
      onRun(extraction, uploadedFiles, activeDecision?.action ?? null, poFiles);
    } catch (requestError) {
      setError(
        requestError instanceof TypeError
          ? "Unable to reach the extraction service. Please refresh the page and try again."
          : requestError instanceof Error
            ? requestError.message
            : "Extraction failed.",
      );
    } finally {
      setIsExtracting(false);
    }
  };

  // Duplicate popup actions: they only record the decision and close. No extraction starts.
  const handleModalCreateRevision = () => {
    const quoteNumber = duplicateData?.quoteNumber ?? "";
    setDuplicateDecision({ action: "revision", bu: selectedBU, quoteNumber });
    onDuplicateDecision?.({ action: "revision", quoteNumber });
    setDuplicateModalOpen(false);
  };

  const handleModalCreateNewQuote = () => {
    setDuplicateDecision({ action: "new", bu: selectedBU, quoteNumber: "" });
    onDuplicateDecision?.({ action: "new" });
    setDuplicateModalOpen(false);
  };

  // View an earlier quote made from this same PDF (full extraction, specs and price breakdown)
  const handleViewDuplicate = async (match: DuplicateMatch) => {
    try {
      const local = getLocalQuotes().find((l) => l.draftSequenceId === match.quoteNumber);
      let record = local as QuoteRecord | undefined;
      let payload = local?.formPayload;
      if (!payload) {
        const response = await fetch(`${apiBase()}/api/quotes/${match.id}`);
        if (!response.ok) throw new Error("Could not load that quote.");
        const data = await response.json();
        record = data.quote as QuoteRecord;
        payload = data.quote?.formPayload;
      }
      if (!record || !payload) throw new Error("That quote has no saved extraction to show.");
      setDuplicateModalOpen(false);
      onViewQuote?.(record, payload);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not open that quote.");
    }
  };

  const handleModalCancel = () => {
    setDuplicateModalOpen(false);
    setUploadedFiles([]);
    setDuplicateDecision(null);
    setDuplicateData(null);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-3xl font-bold tracking-tight">Input Form</h1>
        <p className="mt-1 text-base text-muted-foreground">
          Enter customer email content and upload drawings and/or purchase orders to begin
          extraction.
        </p>
      </div>

      <Card className="transition-colors hover:border-muted-foreground/30">
        <CardHeader>
          <CardTitle className="text-xl font-semibold">Request / Email Details</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Label htmlFor="rfq-email">Paste the customer&apos;s RFQ email content</Label>
          <Textarea
            id="rfq-email"
            className="min-h-[250px]"
            value={emailText}
            onChange={(event) => setEmailText(event.target.value)}
          />
          <div className="flex justify-end">
            <Button variant="ghost" size="sm" onClick={() => setEmailText("")}>
              Clear
            </Button>
          </div>
          <Label htmlFor="rfq-notes">
            Additional notes <span className="font-normal text-muted-foreground">(optional)</span>
          </Label>
          <Textarea
            id="rfq-notes"
            className="min-h-[90px]"
            placeholder="e.g. Cerakote BOM: Primer – none; Topcoat – Cerakote H-146 Graphite Black; Mask all threads. Use this when the drawing or CAD file doesn't list the coating."
            value={notesText}
            onChange={(event) => setNotesText(event.target.value)}
          />
        </CardContent>
      </Card>

      <Card className="transition-colors hover:border-muted-foreground/30">
        <CardHeader>
          <CardTitle className="text-xl font-semibold">
            Upload Purchase Order or Scope of Work (SOW){" "}
            <span className="text-sm font-normal text-muted-foreground">(optional)</span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-border bg-surface px-6 py-8 text-center ${isPoDragging ? "border-primary bg-accent" : ""}`}
            onClick={() => poInputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setIsPoDragging(true);
            }}
            onDragLeave={() => setIsPoDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setIsPoDragging(false);
              addPoFiles(event.dataTransfer.files);
            }}
          >
            <Upload className="size-7 text-muted-foreground" />
            <p className="mt-2 text-base font-medium">Drop a purchase order or scope of work here</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Upload a PO or a customer scope of work on its own (repeat orders, or jobs where the
              customer gives sizes and finish requirements instead of drawings) or together with
              drawings. Unit prices are captured when the PO lists them; sizes and finish
              requirements are read from a SOW. PDF, PNG, JPEG, WEBP, Excel, CSV.
            </p>
            <input
              ref={poInputRef}
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp,.xlsx,.xls,.xlsm,.csv"
              multiple
              className="hidden"
              onChange={(event) => {
                if (event.target.files) addPoFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-3"
              onClick={(event) => {
                event.stopPropagation();
                poInputRef.current?.click();
              }}
            >
              Browse files
            </Button>
          </div>
          <div className="space-y-3">
            {poFiles.map((file) => (
              <div
                key={`${file.name}-${file.lastModified}`}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-background p-3"
              >
                <FileText className="size-5 text-muted-foreground" />
                <span className="text-base font-medium">{file.name}</span>
                <Badge variant="neutral">PO</Badge>
                <div className="ml-auto flex items-center gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => openFile(file)}>
                    <Eye className="size-4" /> Open in new tab
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setPoFiles((current) => current.filter((item) => item !== file))}
                  >
                    <X className="size-4" /> Remove
                  </Button>
                </div>
              </div>
            ))}
            {!poFiles.length && (
              <p className="text-sm text-muted-foreground">No purchase orders uploaded.</p>
            )}
          </div>
        </CardContent>
      </Card>

      <Card className="transition-colors hover:border-muted-foreground/30">
        <CardHeader>
          <CardTitle className="text-xl font-semibold">
            Upload Drawings / Scope of Work / Part Details{" "}
            <span className="text-sm font-normal text-muted-foreground">
              (optional when a purchase order or scope of work already lists the parts)
            </span>
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div
            className={`flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed border-border bg-surface px-6 py-10 text-center ${isDragging ? "border-primary bg-accent" : ""}`}
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(event) => {
              event.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setIsDragging(false);
              addFiles(event.dataTransfer.files);
            }}
          >
            <Upload className="size-7 text-muted-foreground" />
            <p className="mt-3 text-base font-medium">Drop drawing files here</p>
            <p className="mt-1 text-sm text-muted-foreground">
              Upload or drop files. Limit 20 MB per file (50 MB for STEP). Supported: PDF, PNG,
              JPEG, WEBP, STEP/STP
            </p>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/pdf,image/png,image/jpeg,image/webp,.step,.stp"
              multiple
              className="hidden"
              onChange={(event) => {
                if (event.target.files) addFiles(event.target.files);
                event.target.value = "";
              }}
            />
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="mt-4"
              onClick={(event) => {
                event.stopPropagation();
                fileInputRef.current?.click();
              }}
            >
              Browse files
            </Button>
          </div>
          <div className="space-y-3">
            {uploadedFiles.map((file) => (
              <div
                key={`${file.name}-${file.lastModified}`}
                className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-background p-3 transition-colors hover:border-muted-foreground/30"
              >
                <FileText className="size-5 text-muted-foreground" />
                <span className="text-base font-medium">{file.name}</span>
                <span className="text-sm text-muted-foreground">
                  {(file.size / 1024).toLocaleString(undefined, { maximumFractionDigits: 0 })} KB
                </span>
                <Badge variant="neutral">{file.name.split(".").pop()?.toUpperCase()}</Badge>
                <div className="ml-auto flex items-center gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => openFile(file)}>
                    <Eye className="size-4" /> View
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      setUploadedFiles((current) => current.filter((item) => item !== file))
                    }
                  >
                    <X className="size-4" /> Remove
                  </Button>
                </div>
              </div>
            ))}
            {!uploadedFiles.length && (
              <p className="text-sm text-muted-foreground">No files selected yet.</p>
            )}
            {error && <p className="text-sm font-medium text-destructive">{error}</p>}
          </div>
        </CardContent>
      </Card>

      <Card className="transition-colors hover:border-muted-foreground/30">
        <CardHeader>
          <CardTitle className="text-xl font-semibold">Additional Info</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-3">
            <Label>Parts delivered in hand?</Label>
            <RadioGroup defaultValue="receiving" className="flex flex-wrap gap-6">
              <div className="flex items-center gap-2">
                <RadioGroupItem value="receiving" id="in-hand-yes" />
                <Label htmlFor="in-hand-yes" className="font-normal">
                  At receiving
                </Label>
              </div>
              <div className="flex items-center gap-2">
                <RadioGroupItem value="not-received" id="in-hand-no" />
                <Label htmlFor="in-hand-no" className="font-normal">
                  Not received
                </Label>
              </div>
            </RadioGroup>
          </div>
          <div className="space-y-2">
            <Label>Business Unit</Label>
            <Select
              value={selectedBU}
              onValueChange={(val) => {
                setSelectedBU(val);
                onBusinessUnitChange?.(val);
              }}
            >
              <SelectTrigger className="w-full sm:w-80">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {businessUnits.map((bu) => (
                  <SelectItem key={bu} value={bu}>
                    {bu}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      <Card className="transition-colors hover:border-muted-foreground/30">
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="text-xl font-semibold">Process the RFQ</CardTitle>
            <Badge variant="outline" className="text-xs gap-1 font-normal">
              <Sparkles className="size-3 text-primary" /> Dynamic Model Selection
            </Badge>
          </div>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-end gap-4">
            <Button size="lg" disabled={isExtracting} onClick={() => void executeExtraction()}>
              {isExtracting ? "EXTRACTING..." : "RUN Extraction"} <ArrowRight className="size-4" />
            </Button>
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <Label>AI Model</Label>
                {isLoadingModels ? (
                  <RefreshCw className="size-3 animate-spin text-muted-foreground" />
                ) : null}
              </div>
              <Select value={selectedModel} onValueChange={setSelectedModel}>
                <SelectTrigger className="w-full sm:w-96">
                  <SelectValue placeholder="Select model" />
                </SelectTrigger>
                <SelectContent className="max-h-80">
                  {models.map((model) => (
                    <SelectItem key={model.id} value={model.id}>
                      <div className="flex flex-col text-left py-0.5">
                        <span className="font-medium text-sm">
                          {model.name}
                          {model.isDefault ? (
                            <span className="ml-1.5 text-xs text-primary font-bold">(Default)</span>
                          ) : null}
                        </span>
                        {model.description ? (
                          <span className="text-xs text-muted-foreground line-clamp-1 max-w-sm">
                            {model.description}
                          </span>
                        ) : null}
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {activeDecision ? (
            <p className="mt-3 text-xs text-muted-foreground">
              Duplicate PDF:{" "}
              {activeDecision.action === "revision"
                ? `this will be a new revision of ${activeDecision.quoteNumber}`
                : "this will be saved as a separate new quote"}
              . Pick the business unit, then press RUN Extraction when you are ready.
            </p>
          ) : null}
        </CardContent>
      </Card>

      {/* Duplicate Warning Modal (REQ-004, Section 4.2) */}
      <DuplicateDrawingDialog
        open={duplicateModalOpen}
        onOpenChange={setDuplicateModalOpen}
        data={duplicateData}
        onCreateRevision={handleModalCreateRevision}
        onCreateNewQuote={handleModalCreateNewQuote}
        onCancel={handleModalCancel}
        onViewQuote={onViewQuote ? handleViewDuplicate : undefined}
      />
    </div>
  );
}
