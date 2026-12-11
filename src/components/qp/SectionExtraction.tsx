import { useState, useEffect, useMemo } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  CheckCircle,
  ChevronDown,
  Edit,
  ExternalLink,
  Sliders,
  DollarSign,
  FileSpreadsheet,
  Layers,
  User,
  TableProperties,
  Box,
  Eye,
  Info,
} from "lucide-react";
import { Field, KV, SubSection } from "./bits";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import type { ExtractionResult, ExtractionPart } from "./SectionInput";
import { downloadOdooCsv } from "@/lib/odooCsvExport";
import { buildQuoteNotes } from "@/lib/quoteNotes";
import { fmtRate, useRateDefaults, type RateUnit } from "@/lib/rates";
import { areaPairText, sqFtText, sqInText, wholeText } from "@/lib/displayFormat";
import { RateInput } from "./RateInput";
import {
  DEFAULT_BENT_FACTOR,
  bentFactorPatch,
  clampBentFactor,
  manualAreaPatch,
} from "@/lib/sowArea";
import { Input } from "@/components/ui/input";
import { commitQuote } from "@/lib/quoteCommit";
import {
  PricingModel,
  PricingSourceTabs,
  PriceModelInfo,
  type PartPatch,
  type PartPricingSources,
  type PricingDocument,
} from "./PricingModel";

export type PricingPartBreakdown = {
  priced: boolean;
  partNumber: string | null;
  partName: string | null;
  quantity: number;
  totalArea?: number;
  directCost?: number;
  pricePerUnit?: number;
  estimatedPricePerUnit?: number;
  priceSource?: string;
  totalLineItem?: number;
  reason?: string;
  /** Rate class (powder / ceramic / other), also present when the part could not be priced. */
  rateClass?: string;
  rates?: {
    coatingPerSi: number;
    maskingPerSi: number;
    defaultCoatingPerSi: number;
    defaultMaskingPerSi: number;
    rateClass: string;
    coatingOverridden: boolean;
    maskingOverridden: boolean;
  };
  breakdown?: {
    masking?: {
      totalArea: number;
      maskedArea: number;
      holes: number;
      holesDescription: string;
      cost: number;
      unmeasured?: boolean;
      rateText: string;
      unitCostText: string;
    };
    mediaBlasting?: {
      totalArea: number;
      timeMinutes: number;
      timeText: string;
      timeRateText: string;
      cost: number;
      costText: string;
    };
    coating?: {
      processName: string;
      totalArea: number;
      timeMinutes: number;
      timeText: string;
      timeRateText: string;
      cost: number;
      costText: string;
      costRateText: string;
      materialOz: number;
      materialText: string;
      materialRateText: string;
      colorComplexity: string;
      ovenTime: string;
    };
  };
  adjustments?: {
    partMarking?: { applied: boolean; cost: number; text: string };
    packaging?: { applied: boolean; cost: number; text: string };
    chemFilm: {
      applied: boolean;
      charge: number;
      lotFee: number;
      ratePerSqIn: number;
      text: string;
    };
    rushOrder: { cost: number; pct: number; text: string };
    setupExtraWork: { cost: number; pct: number; text: string };
    shipping: { cost: number; pct: number; text: string };
    discount: { cost: number; pct: number; text: string };
    overheadProfit: { cost: number; pct: number; text: string };
  };
  summary?: {
    processLabel?: string;
    cerakoteWithoutMasking: string;
    cerakoteWithMasking: string;
    maskingExtra?: string;
    mediaBlasting: string;
    chemFilm: string;
    pricePerUnit: string;
    totalLineItem: string;
  };
  totals?: {
    baseCost: number;
    calculatedPrice: number;
    pricePerUnit: number;
    totalLineItem: number;
  };
};

export type PricingResponse = {
  quoteTotal: number;
  certificateOfConformance?: { required: boolean; rate: number; charge: number };
  chemFilm: {
    requested: boolean;
    ratePerSqIn: number;
    subtotal: number;
    minimumLotFee: number;
  };
  partMarking?: {
    required: boolean;
    units: number;
    ratePerUnit: number;
    minimumCharge: number;
    charge: number;
    product: string;
  };
  lotFees?: {
    items: Array<{
      product: string;
      description: string;
      color: string | null;
      groupTotal: number;
      minimum: number;
      fee: number;
    }>;
    total: number;
  };
  results: PricingPartBreakdown[];
};

const formatMoney = (value: number) => `$${value.toFixed(2)}`;

function renderConfidenceBadge(tier?: string | null) {
  if (!tier) return null;
  let variant: "success" | "warning" | "danger" | "neutral" = "neutral";
  if (tier === "HIGH") variant = "success";
  else if (tier === "MEDIUM-HIGH") variant = "success";
  else if (tier === "MEDIUM") variant = "warning";
  else if (tier === "LOW-MEDIUM") variant = "warning";
  else if (tier === "LOW") variant = "danger";
  return <Badge variant={variant}>{tier} confidence</Badge>;
}

function parts_forSow(parts: ExtractionPart[]): ExtractionPart[] {
  return parts.filter((p) => p.areaSource === "sow_estimate" && p.sowDimensions);
}

// Reusable Pricing Item Group with clean bold headers (doubled font size per PRD v2 Item 3) and small-print parentheticals
function PricingGroupCard({
  title,
  costBadge,
  rows,
}: {
  title: string;
  costBadge?: string | undefined;
  rows: Array<{
    label: string;
    value: string;
    parenthetical?: string | undefined;
  }>;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 sm:p-5 shadow-2xs">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2 border-b border-border/50 pb-3">
        <h4 className="text-xl sm:text-2xl font-bold tracking-tight text-foreground">{title}</h4>
        {costBadge ? (
          <span className="text-sm sm:text-base font-bold tabular-nums text-primary bg-primary/10 px-3 py-1 rounded-md">
            {costBadge}
          </span>
        ) : null}
      </div>
      <div className="divide-y divide-border/40">
        {rows.map((r, i) => (
          <div
            key={i}
            className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-2"
          >
            <span className="text-sm font-semibold text-foreground">{r.label}:</span>
            <span className="text-right tabular-nums text-sm">
              <span className="font-medium">{r.value}</span>
              {r.parenthetical ? (
                <span className="ml-1.5 inline-block text-xs font-normal text-muted-foreground">
                  ({r.parenthetical})
                </span>
              ) : null}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface PartDetailCardProps {
  part: ExtractionPart;
  index: number;
  pricing?: PricingPartBreakdown | undefined;
  extractionNotes?: string[] | undefined;
  uploadedFiles?: File[] | undefined;
  onOpenDrawing?: (drawingName?: string | null) => void;
  onBackToSummary?: (() => void) | undefined;
  /** Uploaded purchase order / scope-of-work files (blob URLs) for the "Source documents" card. */
  poDocuments?: PricingDocument[];
  onPatch?: ((patch: PartPatch) => void) | undefined;
  globalBentFactor?: number;
  rateUnit?: RateUnit;
  sources?: PartPricingSources | undefined;
  sourcesLoading?: boolean;
  hasPurchaseOrder?: boolean;
}

function PartDetailCard({
  part,
  index,
  pricing,
  extractionNotes = [],
  uploadedFiles = [],
  onOpenDrawing,
  onBackToSummary,
  poDocuments = [],
  onPatch,
  globalBentFactor = DEFAULT_BENT_FACTOR,
  rateUnit = "SF",
  sources,
  sourcesLoading = false,
  hasPurchaseOrder = false,
}: PartDetailCardProps) {
  const rateDefaults = useRateDefaults();
  const [manualArea, setManualArea] = useState("");
  const [bentInput, setBentInput] = useState("");
  const [activeTab, setActiveTab] = useState<string>("spec");

  const partNumber = part.partNumber || `Part #${index + 1}`;
  const partName = part.partName || "Unnamed Part";
  const totalArea = Number(part.totalSurfaceAreaSqIn) || 0;
  const rawMasking = Number(part.maskingAreaSqIn) || 0;
  const maskingSqIn = Math.min(rawMasking, totalArea);
  const coatingSqIn =
    part.coatingAreaSqIn != null
      ? Number(part.coatingAreaSqIn)
      : Math.max(0, Math.round((totalArea - maskingSqIn) * 100) / 100);
  const quantity = Number(part.quantity) || 1;

  // Masking breakdown numbers
  const masking = pricing?.breakdown?.masking;
  const mediaBlasting = pricing?.breakdown?.mediaBlasting;
  const coating = pricing?.breakdown?.coating;
  const adjustments = pricing?.adjustments;
  const summary = pricing?.summary;
  // Rate edits only change lines priced by the QuotePilot estimate.
  const ratesEditable = !pricing?.priceSource || pricing.priceSource === "QP_ESTIMATE";
  const setPartRate = (patch: {
    coatingPerSqIn?: number | undefined;
    maskingPerSqIn?: number | undefined;
  }) => {
    const merged = { ...part.rateOverride, ...patch };
    if (merged.coatingPerSqIn === undefined) delete merged.coatingPerSqIn;
    if (merged.maskingPerSqIn === undefined) delete merged.maskingPerSqIn;
    onPatch?.({ rateOverride: Object.keys(merged).length ? merged : undefined });
  };

  const unitPrice = pricing?.pricePerUnit ?? 5.0;
  const lineTotal = pricing?.totalLineItem ?? unitPrice * quantity;

  // Coating BOM items strictly from extracted data
  const coatingBomEntries: Array<{ label: string; value: string; warn?: boolean }> = [
    {
      label: "Masking",
      value: part.coatingBom?.masking || "None",
      warn: !part.coatingBom?.masking || part.coatingBom.masking.toLowerCase() === "none",
    },
    {
      label: "Media Blasting",
      value: part.coatingBom?.mediaBlasting || "Not listed",
      warn:
        !part.coatingBom?.mediaBlasting ||
        part.coatingBom.mediaBlasting.toLowerCase() === "not listed",
    },
    { label: "Primer", value: part.coatingBom?.primer || "NOT_SPECIFIED" },
    { label: "Prep", value: part.coatingBom?.prep || part.prepType || "NOT_SPECIFIED" },
    { label: "Topcoat", value: part.coatingBom?.topcoat || "NOT_SPECIFIED" },
    { label: "Color", value: part.coatingBom?.color || "NOT_SPECIFIED" },
    { label: "Coverage", value: part.coatingBom?.coverage || "NOT_SPECIFIED" },
    { label: "Sequencing", value: part.coatingBom?.sequencing || "NOT_SPECIFIED" },
  ];

  return (
    <div className="rounded-xl border border-primary/40 bg-card shadow-md">
      {/* Header bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 p-4 sm:p-5 bg-muted/20">
        <div className="flex flex-wrap items-center gap-2.5">
          {onBackToSummary && (
            <Button
              variant="outline"
              size="sm"
              onClick={onBackToSummary}
              className="h-8 gap-1 text-xs"
            >
              <ArrowLeft className="size-3.5" /> Back to Summary
            </Button>
          )}
          <Badge variant="outline" className="font-mono text-sm px-2.5 py-1 font-bold">
            {partNumber}
          </Badge>
          {part.isProvisional ? (
            <Badge variant="danger" className="text-xs font-bold uppercase tracking-wide">
              PROVISIONAL
            </Badge>
          ) : null}
          {part.isAssembly ? (
            <Badge variant="neutral" className="text-xs">
              Assembly {part.assemblyConfidence ? `(${part.assemblyConfidence})` : ""}
            </Badge>
          ) : null}
          {part.quoteTarget ? (
            <Badge variant="outline" className="text-xs font-semibold">
              Scope: {part.quoteTarget}
            </Badge>
          ) : null}
          <span className="text-base font-semibold text-foreground">{partName}</span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {uploadedFiles && uploadedFiles.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => onOpenDrawing?.(part.sourceDrawingFile)}
              className="h-8 gap-1.5 text-xs font-semibold"
            >
              <Eye className="size-3.5" /> View Drawing
            </Button>
          )}
          <span className="text-2xl font-bold tabular-nums text-primary bg-primary/10 px-3 py-1 rounded-md">
            Line Total: {formatMoney(lineTotal)} ({quantity} pcs)
          </span>
        </div>
      </div>

      {/* 3 Tabs: Specifications | Pricing Breakdown | Notes & Warnings */}
      <div className="p-4 sm:p-5">
        {/* Coating type of this part, shown above the tabs so it is visible on every tab */}
        <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Coating type">
          <span className="text-sm font-semibold text-foreground">Coating Type:</span>
          {(
            [
              { key: "powder", label: "Powder" },
              { key: "ceramic", label: "Cerakote" },
              { key: "other", label: "Other Coatings" },
            ] as const
          ).map((c) => {
            const on = (pricing?.rates?.rateClass ?? pricing?.rateClass) === c.key;
            return (
              <span
                key={c.key}
                className={
                  on
                    ? "rounded-md border border-green-700 bg-green-50 px-3 py-1 text-sm font-bold text-green-800"
                    : "rounded-md border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-400"
                }
              >
                {c.label}
              </span>
            );
          })}
          <span
            className={
              adjustments?.chemFilm?.applied
                ? "rounded-md border border-green-700 bg-green-50 px-3 py-1 text-sm font-bold text-green-800"
                : "rounded-md border border-slate-200 bg-slate-100 px-3 py-1 text-sm font-medium text-slate-400"
            }
          >
            Chem Film
          </span>
        </div>
        <Tabs value={activeTab} onValueChange={setActiveTab} className="w-full">
          <TabsList className="grid w-full grid-cols-3 bg-muted/70 p-1 mb-5">
            <TabsTrigger
              value="spec"
              className="gap-2 py-2 text-sm font-medium data-[state=active]:bg-white data-[state=active]:text-base data-[state=active]:font-bold data-[state=active]:text-green-800 data-[state=active]:ring-2 data-[state=active]:ring-green-700 data-[state=inactive]:bg-slate-200 data-[state=inactive]:text-slate-400"
            >
              <Sliders className="size-4" />
              <span>Specifications</span>
            </TabsTrigger>
            <TabsTrigger
              value="pricing"
              className="gap-2 py-2 text-sm font-medium data-[state=active]:bg-white data-[state=active]:text-base data-[state=active]:font-bold data-[state=active]:text-green-800 data-[state=active]:ring-2 data-[state=active]:ring-green-700 data-[state=inactive]:bg-slate-200 data-[state=inactive]:text-slate-400"
            >
              <DollarSign className="size-4" />
              <span>Pricing Breakdown</span>
            </TabsTrigger>
            <TabsTrigger
              value="notes"
              className="gap-2 py-2 text-sm font-medium data-[state=active]:bg-white data-[state=active]:text-base data-[state=active]:font-bold data-[state=active]:text-green-800 data-[state=active]:ring-2 data-[state=active]:ring-green-700 data-[state=inactive]:bg-slate-200 data-[state=inactive]:text-slate-400"
            >
              <FileSpreadsheet className="size-4" />
              <span>Notes & Warnings</span>
            </TabsTrigger>
          </TabsList>

          {/* TAB 1: SPECIFICATIONS (Auto-populated from extraction, ZERO dummy placeholders) */}
          <TabsContent value="spec" className="space-y-5 focus-visible:outline-none">
            <SubSection title="General Specifications" tone="muted">
              <div className="divide-y divide-border/30">
                <Field
                  label="Drawing File"
                  editable={false}
                  value={
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-medium">
                        {part.sourceDrawingFile || (uploadedFiles[0]?.name ?? "NOT_SPECIFIED")}
                      </span>
                      {uploadedFiles.length > 0 && (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => onOpenDrawing?.(part.sourceDrawingFile)}
                          className="h-6 gap-1 text-xs font-semibold px-2"
                        >
                          <Eye className="size-3" /> View Original Drawing
                        </Button>
                      )}
                    </div>
                  }
                />
                <Field label="Part Number" value={part.partNumber || "NOT_FOUND"} />
                <Field label="Part Name" value={part.partName || "NOT_SPECIFIED"} />
                <Field label="Revision" value={part.revision || "NOT_SPECIFIED"} />
                <Field
                  label="Is Assembly"
                  value={
                    part.isAssembly === true
                      ? `Yes (${part.assemblyConfidence || "HIGH"} confidence)`
                      : part.isAssembly === false
                        ? "No"
                        : "NOT_SPECIFIED"
                  }
                />
                {part.quoteTarget && <Field label="Quote Target" value={part.quoteTarget} />}
                <Field
                  label="Coating Present?"
                  value={
                    part.coatingPresent === false
                      ? "No (Explicit Negation / Uncoated)"
                      : part.coatingPresent === true
                        ? "Yes"
                        : "NOT_SPECIFIED"
                  }
                />
                <Field
                  label="(E) Coating?"
                  value={part.existingCoating || "NOT_SPECIFIED"}
                  warn={!part.existingCoating || part.existingCoating === "NOT_SPECIFIED"}
                />
                <Field label="Material" value={part.material || "NOT_SPECIFIED"} />
                <Field label="Part Mark" value={part.partMark ? "Yes" : "No"} />
                {part.partMarkSpec ? (
                  <Field label="Part Mark Spec" value={part.partMarkSpec} />
                ) : null}
                <Field label="Prep Type" value={part.prepType || "NOT_SPECIFIED"} />
                <Field
                  label="Scale Present?"
                  value={
                    part.hasScale === true
                      ? "Yes"
                      : part.hasScale === false
                        ? "No"
                        : "NOT_SPECIFIED"
                  }
                  warn={part.hasScale == null}
                />
                <Field
                  label="Total Surface"
                  editable={false}
                  value={
                    <span className="flex items-center gap-2">
                      <span className="text-lg font-bold tabular-nums">
                        {sqInText(totalArea)}
                        {"\u00A0\u00A0\u00A0"}({sqFtText(totalArea)})
                      </span>
                      {renderConfidenceBadge(part.areaConfidence)}
                    </span>
                  }
                />
                {part.estimationMethod && (
                  <Field label="Estimation Method" editable={false} value={part.estimationMethod} />
                )}
                {part.areaSource === "none" || (part.areaSource == null && totalArea === 0) ? (
                  <Field
                    label="Area Status"
                    editable={false}
                    warn
                    value={
                      part.areaUnknownReason ||
                      "Surface area could not be determined from the uploaded documents."
                    }
                  />
                ) : null}
                <Field label="Coating Area (SF)" value={sqFtText(coatingSqIn)} />
                <Field label="Masking Area (SF)" value={sqFtText(maskingSqIn)} />
                {part.generalShape ? (
                  <Field label="General Shape" editable={false} value={part.generalShape} />
                ) : null}
                {part.dimensions?.shapeType ? (
                  <Field
                    label="Dimensions / Shape"
                    editable={false}
                    value={`Shape: ${part.dimensions.shapeType}${part.dimensions.source ? ` (Source: ${part.dimensions.source})` : ""}`}
                  />
                ) : null}
              </div>
            </SubSection>

            {(() => {
              const sowMode =
                !!part.sowDimensions || part.areaSource === "none" || part.areaSource === "manual";
              return (
              <SubSection
                title={sowMode ? "Surface Area Review (Scope of Work)" : "Surface Area Override"}
                tone="muted"
              >
                <p className="mb-3 text-xs text-muted-foreground">
                  {sowMode ? (
                    <>
                      {part.sowDimensions
                        ? `Size from the scope of work: ${part.sowDimensions.printed ?? `${part.sowDimensions.lengthIn}" x ${part.sowDimensions.widthIn}"`}. `
                        : "No size was found in the uploaded documents. "}
                      Area is an estimate until a drawing or flat pattern is available - adjust it
                      here and pricing updates automatically.
                    </>
                  ) : (
                    <>
                      Think the total surface area is off? Enter your own value here and pricing
                      updates automatically. You can restore the QP value at any time.
                    </>
                  )}
                </p>
                <div className="flex flex-wrap items-end gap-4">
                  {part.sowDimensions ? (
                    <div className="space-y-1">
                      <Label className="text-xs">
                        Optional flange allowance, this part (1.00 = none) · all parts:{" "}
                        {globalBentFactor}
                      </Label>
                      <div className="flex items-center gap-2">
                        <Input
                          type="number"
                          min={1}
                          max={3}
                          step={0.01}
                          className="h-8 w-28"
                          placeholder={String(part.bentFactor ?? globalBentFactor)}
                          value={bentInput}
                          onChange={(e) => setBentInput(e.target.value)}
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={!bentInput}
                          onClick={() => {
                            onPatch?.(
                              bentFactorPatch(
                                part.sowDimensions!,
                                clampBentFactor(Number(bentInput)),
                                { override: true, masking: maskingSqIn },
                              ),
                            );
                            setBentInput("");
                          }}
                        >
                          Apply to this part
                        </Button>
                        {part.bentFactorOverride ? (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              onPatch?.(
                                bentFactorPatch(part.sowDimensions!, globalBentFactor, {
                                  override: false,
                                  masking: maskingSqIn,
                                }),
                              )
                            }
                          >
                            Use QP
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  ) : null}
                  <div className="space-y-1">
                    <Label className="text-xs">Enter surface area manually (SI)</Label>
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        min={0}
                        step={0.01}
                        className="h-8 w-32"
                        value={manualArea}
                        onChange={(e) => setManualArea(e.target.value)}
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={!(Number(manualArea) > 0)}
                        onClick={() => {
                          const keep =
                            !part.aiArea && part.areaSource !== "manual"
                              ? {
                                  aiArea: {
                                    totalSurfaceAreaSqIn: part.totalSurfaceAreaSqIn,
                                    coatingAreaSqIn: part.coatingAreaSqIn,
                                    areaConfidence: part.areaConfidence,
                                    estimationMethod: part.estimationMethod,
                                    reasoningSummary: part.reasoningSummary,
                                    areaSource: part.areaSource ?? null,
                                  },
                                }
                              : {};
                          onPatch?.({ ...keep, ...manualAreaPatch(Number(manualArea), maskingSqIn) });
                          setManualArea("");
                        }}
                      >
                        Set area
                      </Button>
                      {part.aiArea ? (
                        <Button
                          size="sm"
                          variant="ghost"
                          onClick={() => {
                            const a = part.aiArea!;
                            onPatch?.({
                              totalSurfaceAreaSqIn: a.totalSurfaceAreaSqIn,
                              coatingAreaSqIn: a.coatingAreaSqIn,
                              areaConfidence: a.areaConfidence,
                              estimationMethod: a.estimationMethod,
                              reasoningSummary: a.reasoningSummary,
                              areaSource: a.areaSource ?? undefined,
                              aiArea: null,
                            });
                          }}
                        >
                          Reset to QP value ({sqInText(part.aiArea.totalSurfaceAreaSqIn)})
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </SubSection>
              );
            })()}

            {/* Preserved BOM Items SubSection (Per PRD v4: Preserve BOM separately) */}
            {part.bomItems && part.bomItems.length > 0 && (
              <SubSection title="Bill of Materials (BOM) — Preserved Separately" tone="plain">
                <p className="mb-2 text-xs text-muted-foreground">
                  Preserved separately for reference and component scope analysis — not merged into
                  primary quote target.
                </p>
                <div className="overflow-x-auto rounded border border-border">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-muted/60 font-semibold border-b border-border">
                      <tr>
                        <th className="p-2">Item #</th>
                        <th className="p-2">Part Number</th>
                        <th className="p-2">Description</th>
                        <th className="p-2 text-right">Qty</th>
                        <th className="p-2">Material</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border/40">
                      {part.bomItems.map((item, idx) => (
                        <tr key={idx} className="hover:bg-muted/20">
                          <td className="p-2 font-mono">{item.itemNumber || idx + 1}</td>
                          <td className="p-2 font-medium">{item.partNumber || "NOT_SPECIFIED"}</td>
                          <td className="p-2 text-muted-foreground">
                            {item.description || "NOT_SPECIFIED"}
                          </td>
                          <td className="p-2 text-right tabular-nums">{item.quantity ?? 1}</td>
                          <td className="p-2">{item.material || "NOT_SPECIFIED"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </SubSection>
            )}

            <SubSection title="Coating Details (Coating BOM)">
              <p className="mb-3 text-xs text-muted-foreground">
                Extracted verbatim directly from drawing finish specifications (no paraphrasing).
              </p>
              <dl className="grid gap-x-8 sm:grid-cols-2 divide-y sm:divide-y-0 divide-border/40">
                {coatingBomEntries.map(({ label, value, warn }) => (
                  <div
                    key={label}
                    className="flex flex-wrap items-baseline gap-x-3 border-b border-border/50 py-2.5"
                  >
                    <dt className="w-36 shrink-0 text-right text-sm font-bold text-foreground">
                      {label}:
                    </dt>
                    <dd
                      className={`flex-1 text-left text-[15px] ${
                        warn ? "font-medium text-warning" : "text-foreground"
                      }`}
                    >
                      {value}
                      {warn ? (
                        <AlertTriangle className="ml-1.5 inline size-4 align-[-2px] text-warning" />
                      ) : null}
                    </dd>
                  </div>
                ))}
              </dl>
            </SubSection>
          </TabsContent>

          {/* TAB 2: PRICING BREAKDOWN (Backend Calculated, PRD Formatted with Small Print & No Formulas) */}
          <TabsContent value="pricing" className="space-y-5 focus-visible:outline-none">
            <SubSection title="Pricing Calculation & Breakdown" tone="strong">
              <PricingSourceTabs
                part={part}
                sources={sources}
                loading={sourcesLoading}
                hasPurchaseOrder={hasPurchaseOrder}
                qpUnitPrice={pricing?.estimatedPricePerUnit ?? null}
                onPatch={(patch) => onPatch?.(patch)}
              >
                {() => (
                  <div className="space-y-4">
                    {/* 1. Masking & 2. Media Blasting */}
                    <div className="grid gap-4 md:grid-cols-2">
                      <PricingGroupCard
                        title="Masking (per unit)"
                        costBadge={masking ? formatMoney(masking.cost) : undefined}
                        rows={[
                          {
                            label: "Total Area",
                            value: areaPairText(masking?.totalArea ?? totalArea),
                          },
                          {
                            label: "Masked Area",
                            value: `${wholeText(masking?.maskedArea ?? part.maskingAreaSqIn ?? 0)} SI`,
                          },
                          {
                            label: "Holes",
                            value: `${masking?.holes ?? 0}`,
                            parenthetical: masking?.holesDescription || 'less than 1" dia',
                          },
                          {
                            label: "Cost",
                            value: masking ? `$${masking.cost.toFixed(2)} (unit)` : "—",
                            parenthetical: pricing?.rates
                              ? `+${fmtRate(pricing.rates.maskingPerSi, rateUnit)} of total area (${pricing.rates.maskingOverridden ? "custom rate" : `${Math.round((rateDefaults?.maskingPctOfCoatingRate ?? 0) * 100)}% of coating rate`})`
                              : masking?.rateText,
                          },
                          ...(masking?.unmeasured
                            ? [
                                {
                                  label: "Review",
                                  value: "Masked area not measured",
                                  parenthetical:
                                    "Masking is required per the drawing, but the masked area could not be measured. Please review.",
                                },
                              ]
                            : []),
                        ]}
                      />

                      <PricingGroupCard
                        title="Media Blasting"
                        costBadge={mediaBlasting?.costText}
                        rows={[
                          {
                            label: "Total Area",
                            value: areaPairText(mediaBlasting?.totalArea ?? totalArea),
                          },
                          {
                            label: "Time",
                            value:
                              mediaBlasting?.timeText || `${wholeText(totalArea * 0.03)} min/unit`,
                            parenthetical: mediaBlasting?.timeRateText || "0.03 min/SI",
                          },
                        ]}
                      />
                    </div>

                    {/* 3. Coating process & 4. Adjustments */}
                    <div className="grid gap-4 md:grid-cols-2">
                      <PricingGroupCard
                        title={coating?.processName || "Coating Process"}
                        costBadge={coating ? formatMoney(coating.cost) : undefined}
                        rows={[
                          {
                            label: "Total Area",
                            value: areaPairText(coating?.totalArea ?? totalArea),
                          },
                          {
                            label: "Time",
                            value: coating?.timeText || "—",
                            parenthetical: coating?.timeRateText,
                          },
                          {
                            label: "Cost",
                            value: coating?.costText || "—",
                            parenthetical: pricing?.rates
                              ? `${fmtRate(pricing.rates.coatingPerSi, rateUnit)}${pricing.rates.coatingOverridden ? " (custom rate)" : ""}`
                              : coating?.costRateText,
                          },
                          {
                            label: "Material",
                            value: coating?.materialText || "—",
                            parenthetical: coating?.materialRateText,
                          },
                          {
                            label: "Color Complexity",
                            value: coating?.colorComplexity || part.coatingBom?.color || "TBD",
                          },
                          {
                            label: "Oven Time",
                            value: coating?.ovenTime || "TBD",
                          },
                        ]}
                      />

                      <PricingGroupCard
                        title="Adjustments (per unit)"
                        rows={[
                          {
                            label: "Chem Film",
                            value: adjustments?.chemFilm?.text || "—",
                          },
                          ...(adjustments?.partMarking?.applied
                            ? [{ label: "Part marking", value: adjustments.partMarking.text }]
                            : []),
                          ...(adjustments?.packaging?.applied
                            ? [{ label: "Special packaging", value: adjustments.packaging.text }]
                            : []),
                          {
                            label: "Rush order",
                            value: adjustments?.rushOrder?.text || "—",
                          },
                          {
                            label: "Setup / Extra work",
                            value: adjustments?.setupExtraWork?.text || "—",
                          },
                          {
                            label: "Shipping",
                            value: adjustments?.shipping?.text || "—",
                          },
                          {
                            label: "Discount",
                            value: adjustments?.discount?.text || "—",
                          },
                          {
                            label: "Overhead & Profit",
                            value: adjustments?.overheadProfit?.text || "—",
                          },
                          {
                            label: "Price per Unit",
                            value: formatMoney(unitPrice),
                          },
                        ]}
                      />
                    </div>

                    <Separator />

                    {/* 5. PRICING SUMMARY (Matching PRD Section 4 - Doubled header font size) */}
                    <div className="rounded-lg border border-border bg-card p-4 sm:p-5 shadow-2xs">
                      <h4 className="mb-3 text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                        Pricing Summary
                      </h4>
                      <div className="grid gap-2 sm:grid-cols-2 divide-y sm:divide-y-0 divide-border/40 text-sm">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 py-1 border-b border-border/30">
                            <span className="font-semibold text-foreground">
                              {summary?.processLabel || "Coating"} rate:
                            </span>
                            {pricing?.rates ? (
                              <RateInput
                                ariaLabel="Coating rate for this part"
                                value={pricing.rates.coatingPerSi}
                                unit={rateUnit}
                                modified={part.rateOverride?.coatingPerSqIn !== undefined}
                                disabled={!ratesEditable}
                                onCommit={(v) => setPartRate({ coatingPerSqIn: v })}
                              />
                            ) : (
                              <span className="font-medium tabular-nums">—</span>
                            )}
                          </div>
                          <div className="flex items-center justify-between gap-2 py-1 border-b border-border/30">
                            <span className="font-semibold text-foreground">Masking (extra):</span>
                            {pricing?.rates ? (
                              masking && masking.cost === 0 ? (
                                // Display only: the saved rate is kept, it just is not used on this part.
                                <span className="flex items-center gap-2 text-muted-foreground">
                                  <span className="text-[11px] font-normal">
                                    Not needed on this part
                                  </span>
                                  <span>$0.00 /{rateUnit}</span>
                                </span>
                              ) : (
                                <span className="flex items-center gap-2">
                                  <RateInput
                                    ariaLabel="Masking rate for this part"
                                    value={pricing.rates.maskingPerSi}
                                    unit={rateUnit}
                                    modified={part.rateOverride?.maskingPerSqIn !== undefined}
                                    disabled={!ratesEditable}
                                    onCommit={(v) => setPartRate({ maskingPerSqIn: v })}
                                  />
                                  {masking && masking.cost > 0 && coating && coating.cost > 0 ? (
                                    <span className="text-xs text-muted-foreground">
                                      ({Math.round((masking.cost / coating.cost) * 100)}% of{" "}
                                      {formatMoney(coating.cost)})
                                    </span>
                                  ) : null}
                                </span>
                              )
                            ) : (
                              <span className="font-medium tabular-nums">—</span>
                            )}
                          </div>
                          {!ratesEditable && pricing?.priceSource ? (
                            <p className="py-1 text-[11px] text-muted-foreground">
                              This line is priced from{" "}
                              {pricing.priceSource === "PO"
                                ? "the PO"
                                : pricing.priceSource === "PRICELIST"
                                  ? "the Odoo price list"
                                  : pricing.priceSource === "HISTORY"
                                    ? "pricing history"
                                    : "a saved price"}
                              , so rate edits do not change it. They only affect the QP Estimate.
                            </p>
                          ) : null}
                          {part.rateOverride &&
                          (part.rateOverride.coatingPerSqIn !== undefined ||
                            part.rateOverride.maskingPerSqIn !== undefined) ? (
                            <button
                              type="button"
                              onClick={() => onPatch?.({ rateOverride: undefined })}
                              className="py-1 text-left text-[11px] font-semibold text-primary underline-offset-2 hover:underline"
                            >
                              Reset this part to the quote rates
                            </button>
                          ) : null}
                          <div className="flex justify-between py-1">
                            <span className="font-semibold text-foreground">Media Blasting:</span>
                            <span className="font-medium tabular-nums">
                              {summary?.mediaBlasting || "—"}
                            </span>
                          </div>
                        </div>
                        {adjustments?.chemFilm?.applied ? (
                          <div className="space-y-1.5">
                            <div className="flex justify-between py-1 border-b border-border/30">
                              <span className="font-semibold text-foreground">Chem Film:</span>
                              <span className="font-medium tabular-nums">
                                {summary?.chemFilm || "—"}
                              </span>
                            </div>
                          </div>
                        ) : null}
                      </div>
                    </div>

                    {/* Final Highlight Card */}
                    <div className="rounded-xl bg-primary p-5 text-primary-foreground shadow-sm">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex flex-wrap items-baseline gap-2">
                          <span className="text-base font-semibold opacity-90">
                            Price per Unit:
                          </span>
                          <span className="text-3xl font-black tabular-nums">
                            {formatMoney(unitPrice)}
                          </span>
                        </div>
                        <div className="text-right">
                          <span className="text-sm opacity-90 font-medium">
                            Quantity: {quantity} pcs
                          </span>
                        </div>
                      </div>
                      <Separator className="my-3 bg-primary-foreground/25" />
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <span className="text-base font-semibold">
                          Total Line Item ({quantity} Qty):
                        </span>
                        <span className="text-2xl font-black tabular-nums">
                          {formatMoney(lineTotal)}
                        </span>
                      </div>
                    </div>

                    {/* Source documents (moved here from the Part Summary) */}
                    {poDocuments.length > 0 || (uploadedFiles && uploadedFiles.length > 0) ? (
                      <div className="rounded-lg border border-border bg-card p-4 shadow-2xs">
                        <h4 className="mb-2 text-base font-bold text-foreground">
                          Source Documents
                        </h4>
                        <ul className="space-y-1.5 text-sm">
                          {poDocuments.map((d) => (
                            <li
                              key={d.url}
                              className="flex flex-wrap items-center justify-between gap-2"
                            >
                              <span className="truncate text-muted-foreground">{d.name}</span>
                              <a
                                href={d.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                              >
                                <ExternalLink className="size-3.5" /> View original document
                              </a>
                            </li>
                          ))}
                          {onOpenDrawing && uploadedFiles && uploadedFiles.length > 0 ? (
                            <li className="flex flex-wrap items-center justify-between gap-2">
                              <span className="truncate text-muted-foreground">
                                {part.sourceDrawingFile || uploadedFiles[0]?.name}
                              </span>
                              <button
                                type="button"
                                onClick={() => onOpenDrawing(part.sourceDrawingFile)}
                                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 hover:underline"
                              >
                                <ExternalLink className="size-3.5" /> View original drawing
                              </button>
                            </li>
                          ) : null}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                )}
              </PricingSourceTabs>
            </SubSection>
          </TabsContent>

          {/* TAB 3: NOTES & WARNINGS */}
          <TabsContent value="notes" className="space-y-5 focus-visible:outline-none">
            <SubSection title="AI Extraction Notes & Warnings" tone="warning">
              <ul className="space-y-3 text-sm">
                {part.isProvisional ? (
                  <li className="flex items-start gap-2.5 font-medium text-amber-500">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    <span>
                      <strong>Provisional Part Identification:</strong> Part number or title block
                      was not definitively resolved from drawing text. Flagged as provisional for
                      human review.
                    </span>
                  </li>
                ) : null}
                {part.reasoningSummary ? (
                  <li className="flex items-start gap-2.5 text-foreground">
                    <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div>
                      <span className="font-semibold">Area Estimation Reasoning: </span>
                      <span className="text-muted-foreground">{part.reasoningSummary}</span>
                    </div>
                  </li>
                ) : null}
                {part.estimationMethod ? (
                  <li className="flex items-start gap-2.5 text-foreground">
                    <Info className="mt-0.5 size-4 shrink-0 text-primary" />
                    <div>
                      <span className="font-semibold">Estimation Method: </span>
                      <span className="font-mono text-xs">{part.estimationMethod}</span>
                    </div>
                  </li>
                ) : null}
                {extractionNotes.length > 0 ? (
                  extractionNotes.map((note, i) => (
                    <li key={i} className="flex items-start gap-2.5 font-medium text-warning">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                      <span>{note}</span>
                    </li>
                  ))
                ) : !part.isProvisional && !part.reasoningSummary && !part.estimationMethod ? (
                  <li className="flex items-center gap-2 text-muted-foreground text-sm">
                    <Info className="size-4" /> No specific warnings flagged for this part.
                  </li>
                ) : null}
                {part.areaConfidence ? (
                  <li className="flex items-center gap-2 pt-2 border-t border-warning/20">
                    <span className="font-bold text-foreground">Area Confidence:</span>
                    {renderConfidenceBadge(part.areaConfidence)}
                  </li>
                ) : null}
              </ul>
            </SubSection>

            <SubSection title="Estimator Notes (Manual Input)">
              <div className="space-y-2">
                <Label htmlFor={`notes-${partNumber}`} className="text-sm font-semibold">
                  Add internal notes for production or billing
                </Label>
                <Textarea
                  id={`notes-${partNumber}`}
                  className="min-h-[100px] bg-background"
                  placeholder="Enter internal estimator notes here..."
                />
              </div>
            </SubSection>
          </TabsContent>
        </Tabs>
      </div>
    </div>
  );
}

export function SectionExtraction({
  onBack,
  onContinue,
  focusedSection = "overview",
  onSelectSection,
  extraction,
  uploadedFiles = [],
  poFiles = [],
  onPatchPart,
  quoteNumber,
  businessUnit = "OC Custom Coating",
}: {
  poFiles?: File[];
  /** Updates one part (price source / quantity) in the shared extraction. */
  onPatchPart?: (index: number, patch: PartPatch) => void;
  businessUnit?: string;
  onBack: () => void;
  onContinue: () => void;
  focusedSection?: string;
  onSelectSection?: (section: string) => void;
  extraction?: ExtractionResult | null;
  uploadedFiles?: File[];
  quoteNumber?: string;
}) {
  const [customerOpen, setCustomerOpen] = useState(true);
  const [chemFilmRequested, setChemFilmRequested] = useState(false);
  const [pricing, setPricing] = useState<PricingResponse | null>(null);
  const quoteNotes = useMemo(() => buildQuoteNotes(extraction, pricing), [extraction, pricing]);
  const [pricingError, setPricingError] = useState<string | null>(null);

  // Fetch pricing from /api/price whenever extraction or chem film setting updates
  useEffect(() => {
    if (!extraction?.parts.length) {
      setPricing(null);
      return undefined;
    }

    let cancelled = false;
    setPricingError(null);
    const apiUrl = (
      import.meta.env["VITE_EXTRACTION_API_URL"] ||
      (typeof window !== "undefined" &&
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
        ? "http://localhost:4000"
        : "https://quote-craft-pilot.onrender.com")
    ).replace(/\/$/, "");

    fetch(`${apiUrl}/api/price`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        parts: extraction.parts,
        adjustments: { chemFilm: chemFilmRequested },
        rateOverrides: extraction.rateOverrides ?? {},
        quoteOptions: {
          certificateRequired: extraction.purchaseOrder?.certificateRequired === true,
        },
      }),
    })
      .then(async (response) => {
        const payload = await response.json();
        if (!response.ok) throw new Error(payload.message || "Pricing calculation failed.");
        return payload as PricingResponse;
      })
      .then((payload) => {
        if (!cancelled) setPricing(payload);
      })
      .catch((error) => {
        if (!cancelled) {
          setPricingError(error instanceof Error ? error.message : "Pricing failed.");
        }
      });

    return () => {
      cancelled = true;
    };
  }, [extraction, chemFilmRequested]);

  // Pricing sources from Odoo (price list, sales-order history) for the Pricing Model section.
  const [sources, setSources] = useState<Record<number, PartPricingSources>>({});
  const [sourcesLoading, setSourcesLoading] = useState(false);
  const sourcesKey = extraction
    ? JSON.stringify([
        extraction.customer,
        extraction.parts.map(
          ({
            priceSource: _s,
            priceSourceManual: _m,
            rateOverride: _ro,
            priceOverrideUnit: _o,
            priceRef: _r,
            quantity: _q,
            ...rest
          }) => rest,
        ),
        businessUnit,
      ])
    : null;
  useEffect(() => {
    if (!extraction?.parts.length) {
      setSources({});
      return undefined;
    }
    let cancelled = false;
    setSourcesLoading(true);
    const base = (
      import.meta.env["VITE_EXTRACTION_API_URL"] ||
      (typeof window !== "undefined" &&
      (window.location.hostname === "localhost" || window.location.hostname === "127.0.0.1")
        ? "http://localhost:4000"
        : "https://quote-craft-pilot.onrender.com")
    ).replace(/\/$/, "");
    fetch(`${base}/api/odoo/cross-check`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        customer: extraction.customer,
        parts: extraction.parts,
        businessUnit,
      }),
    })
      .then(async (response) => (response.ok ? response.json() : null))
      .then((payload) => {
        if (cancelled) return;
        const next: Record<number, PartPricingSources> = {};
        (payload?.parts ?? []).forEach(
          (p: PartPricingSources, i: number) =>
            (next[i] = { history: p.history, priceList: p.priceList }),
        );
        setSources(next);
      })
      .catch(() => {
        if (!cancelled) setSources({});
      })
      .finally(() => {
        if (!cancelled) setSourcesLoading(false);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourcesKey]);

  // Blob URLs so uploaded purchase orders can be opened in a separate tab / shown inline.
  const poDocuments = useMemo<PricingDocument[]>(
    () => poFiles.map((f) => ({ name: f.name, url: URL.createObjectURL(f) })),
    [poFiles],
  );
  useEffect(() => () => poDocuments.forEach((d) => URL.revokeObjectURL(d.url)), [poDocuments]);

  const handleOpenDrawing = (drawingName?: string | null) => {
    if (!uploadedFiles || uploadedFiles.length === 0) return;
    let targetFile = uploadedFiles[0];
    if (drawingName) {
      const match = uploadedFiles.find(
        (f) =>
          f.name.toLowerCase() === drawingName.toLowerCase() ||
          f.name.toLowerCase().includes(drawingName.toLowerCase()) ||
          drawingName.toLowerCase().includes(f.name.toLowerCase()),
      );
      if (match) targetFile = match;
    }
    if (!targetFile) return;
    const url = URL.createObjectURL(targetFile);
    window.open(url, "_blank", "noopener,noreferrer");
  };

  const handleExportCsv = async () => {
    if (!extraction?.parts?.length) return;
    const customer =
      extraction.customer?.company || extraction.customer?.contact || "Standard Customer";
    try {
      await downloadOdooCsv(
        extraction.parts,
        customer,
        pricing,
        `${quoteNumber || "quotation"}_odoo_import.csv`,
        quoteNumber,
      );
      // Exporting commits the quote, exactly like exporting from the Odoo step.
      if (quoteNumber) {
        await commitQuote({
          status: "EXCEL_EXPORTED",
          draftSequenceId: quoteNumber,
          businessUnit,
          extraction,
        });
      }
    } catch (err) {
      window.alert(err instanceof Error ? err.message : "CSV export failed.");
    }
  };

  // Scope-of-work parts whose area is an estimate (the optional flange allowance applies to these).
  const sowParts = parts_forSow(extraction?.parts ?? []);
  const [globalBentFactor, setGlobalBentFactor] = useState<number>(DEFAULT_BENT_FACTOR);
  const [globalBentInput, setGlobalBentInput] = useState<string>(String(DEFAULT_BENT_FACTOR));
  useEffect(() => {
    const first = (extraction?.parts ?? []).find(
      (p) => p.areaSource === "sow_estimate" && p.bentFactor,
    );
    if (first?.bentFactor) {
      setGlobalBentFactor(first.bentFactor);
      setGlobalBentInput(String(first.bentFactor));
    }
    // only when a new extraction arrives
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extraction?.extractionNotes?.length, extraction?.parts?.length]);
  const applyGlobalBent = () => {
    const f = clampBentFactor(Number(globalBentInput));
    setGlobalBentFactor(f);
    setGlobalBentInput(String(f));
    (extraction?.parts ?? []).forEach((p, i) => {
      if (p.sowDimensions && p.areaSource === "sow_estimate" && !p.bentFactorOverride) {
        onPatchPart?.(
          i,
          bentFactorPatch(p.sowDimensions, f, {
            override: false,
            masking: Number(p.maskingAreaSqIn) || 0,
          }),
        );
      }
    });
  };

  // Determine active part if focused on a specific part ID
  let selectedPartIndex = -1;
  if (focusedSection.startsWith("part-")) {
    const num = parseInt(focusedSection.replace("part-", ""), 10);
    if (!isNaN(num) && num >= 1) {
      selectedPartIndex = num - 1;
    }
  }

  const parts = extraction?.parts ?? [];
  const hasExtractedParts = parts.length > 0;
  const selectedPart =
    selectedPartIndex >= 0 && selectedPartIndex < parts.length ? parts[selectedPartIndex] : null;
  const selectedPartPricing =
    selectedPartIndex >= 0 ? pricing?.results[selectedPartIndex] : undefined;

  const handleRunExtraction = () => {
    onBack();
  };

  // Extracted rows for Part Summary table with deterministic area & masking logic
  const summaryRows = parts.map((part, index) => {
    const priced = pricing?.results[index];
    const totalArea = Number(part.totalSurfaceAreaSqIn) || 0;
    const rawMasking = Number(part.maskingAreaSqIn) || 0;
    const maskingSqIn = Math.min(rawMasking, totalArea);
    const coatingSqIn =
      part.coatingAreaSqIn != null
        ? Number(part.coatingAreaSqIn)
        : Math.max(0, Math.round((totalArea - maskingSqIn) * 100) / 100);

    const isMaskingNeeded =
      (priced?.breakdown?.masking?.cost ?? 0) > 0 ||
      maskingSqIn > 0 ||
      Boolean(part.dimensions?.holes && part.dimensions.holes.length > 0);

    const workType =
      part.coatingBom?.process ||
      (part.coatingBom?.topcoat?.toLowerCase().includes("cerakote")
        ? "Cerakote"
        : part.coatingBom?.topcoat) ||
      "Coating";

    const displayArea = coatingSqIn > 0 ? coatingSqIn : totalArea;

    return {
      id: `part-${index + 1}`,
      index,
      num: String(index + 1),
      partNumber: part.partNumber || "Not provided",
      name: part.partName || "Name not provided",
      summary: part.partSummary || "",
      revision: part.revision || "N/A",
      workType,
      area:
        displayArea === 0
          ? "Unknown"
          : `${part.areaSource === "sow_estimate" ? "≈ " : ""}${sqInText(displayArea)}`,
      areaSf: displayArea > 0 ? sqFtText(displayArea) : "",
      areaTag:
        part.areaSource === "sow_estimate"
          ? "est. from SOW size"
          : part.areaSource === "manual"
            ? "entered manually"
            : displayArea === 0
              ? "no size / drawing"
              : "",
      areaTitle:
        displayArea === 0
          ? part.areaUnknownReason ||
            "Surface area could not be determined: no drawing and no dimensions were found in the uploaded documents."
          : part.reasoningSummary || "",
      pricePerUnit: priced?.priced ? formatMoney(priced.pricePerUnit ?? 0) : "Pending",
      qty: part.quantity != null ? String(part.quantity) : "1 (assumed)",
      total: priced?.priced ? formatMoney(priced.totalLineItem ?? 0) : "Pending",
    };
  });

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold tracking-tight">Extraction Results</h1>
          <p className="mt-1 text-base text-muted-foreground">
            Review customer information, part summary, and pricing breakdown before Odoo
            cross-check.
          </p>
          {extraction ? (
            <p className="mt-1 text-xs font-medium text-muted-foreground">
              Extracted {parts.length} part{parts.length === 1 ? "" : "s"} ·{" "}
              {extraction.extractionNotes?.length || 0} note
              {extraction.extractionNotes?.length === 1 ? "" : "s"} flagged
            </p>
          ) : null}
        </div>

        {/* Submenu Quick Navigation Toggles + Global Action Buttons */}
        <div className="flex flex-wrap items-center gap-2">
          {uploadedFiles && uploadedFiles.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={() => handleOpenDrawing()}
              className="h-8 gap-1.5 text-xs font-semibold"
            >
              <Eye className="size-3.5" /> View Original Drawing
              {uploadedFiles.length > 1 ? "s" : ""}
            </Button>
          )}

          {parts.length > 0 && (
            <Button
              variant="outline"
              size="sm"
              onClick={handleExportCsv}
              className="h-8 gap-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-400 border-emerald-600/30 hover:bg-emerald-500/10"
            >
              <FileSpreadsheet className="size-3.5" /> Export Odoo CSV
            </Button>
          )}

          <div className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border bg-muted/40 p-1">
            <Button
              variant={focusedSection === "overview" || !focusedSection ? "default" : "ghost"}
              size="sm"
              onClick={() => onSelectSection?.("overview")}
              className="h-8 gap-1.5 text-xs font-semibold"
            >
              <Layers className="size-3.5" /> Overview
            </Button>
            <Button
              variant={focusedSection === "customer" ? "default" : "ghost"}
              size="sm"
              onClick={() => onSelectSection?.("customer")}
              className="h-8 gap-1.5 text-xs font-semibold"
            >
              <User className="size-3.5" /> Customer Info
            </Button>
            <Button
              variant={focusedSection === "summary" ? "default" : "ghost"}
              size="sm"
              onClick={() => onSelectSection?.("summary")}
              className="h-8 gap-1.5 text-xs font-semibold"
            >
              <TableProperties className="size-3.5" /> Part Summary
            </Button>
          </div>
        </div>
      </div>

      {hasExtractedParts ? (
        <Alert className="border-success/30 bg-surface-success shadow-2xs">
          <CheckCircle className="size-4 text-success shrink-0" />
          <AlertDescription className="flex w-full flex-wrap items-center justify-between gap-2 text-foreground">
            <span className="font-medium text-sm">
              AI extraction and deterministic pricing complete.
            </span>
            <span className="text-xs font-semibold text-primary">
              Quote Total: {pricing ? formatMoney(pricing.quoteTotal) : "Calculating..."}
            </span>
          </AlertDescription>
        </Alert>
      ) : (
        <Alert className="border-amber-500/30 bg-amber-500/5 shadow-2xs">
          <CheckCircle className="size-4 text-amber-600 shrink-0" />
          <AlertDescription className="flex w-full flex-wrap items-center justify-between gap-3 text-foreground">
            <span className="font-medium text-sm">
              No parts have been extracted yet. Run extraction to generate the quote summary.
            </span>
            <Button variant="default" size="sm" onClick={handleRunExtraction} className="gap-2">
              <ArrowLeft className="size-4" /> Run Extraction
            </Button>
          </AlertDescription>
        </Alert>
      )}

      {/* VIEW MODE 1: PART DETAILS VIEW (When a specific part is clicked) */}
      {selectedPart ? (
        <PartDetailCard
          part={selectedPart}
          index={selectedPartIndex}
          pricing={selectedPartPricing}
          extractionNotes={extraction?.extractionNotes}
          uploadedFiles={uploadedFiles}
          onOpenDrawing={handleOpenDrawing}
          onBackToSummary={() => onSelectSection?.("summary")}
          poDocuments={poDocuments}
          onPatch={(patch) => onPatchPart?.(selectedPartIndex, patch)}
          globalBentFactor={globalBentFactor}
          rateUnit={extraction?.rateUnit ?? "SF"}
          sources={sources[selectedPartIndex]}
          sourcesLoading={sourcesLoading}
          hasPurchaseOrder={Boolean(extraction?.purchaseOrder)}
        />
      ) : (
        <>
          {/* VIEW MODE 2: CUSTOMER INFORMATION SECTION (Shown in 'overview' or 'customer' view) */}
          {(focusedSection === "overview" || focusedSection === "customer" || !focusedSection) && (
            <Card id="section-customer" className="scroll-mt-28 border-primary/30 shadow-2xs">
              <CardHeader className="flex-row items-center justify-between space-y-0 pb-3">
                <div className="flex items-center gap-2.5">
                  <CardTitle className="text-xl font-semibold">Customer Information</CardTitle>
                  <Badge variant="outline" className="text-xs">
                    {extraction?.customer?.company || "Extracted from RFQ"}
                  </Badge>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={customerOpen ? "Collapse" : "Expand"}
                  onClick={() => setCustomerOpen((open) => !open)}
                >
                  <ChevronDown
                    className={`size-4 transition-transform ${customerOpen ? "rotate-180" : ""}`}
                  />
                </Button>
              </CardHeader>
              {customerOpen ? (
                <CardContent className="pt-0 divide-y divide-border/30">
                  {extraction?.customer ? (
                    <>
                      <Field
                        label="Company"
                        value={extraction.customer.company || "Not provided"}
                      />
                      <Field
                        label="Contact"
                        value={extraction.customer.contact || "Not provided"}
                      />
                      <Field label="Email" value={extraction.customer.email || "Not provided"} />
                      <Field label="Phone" value={extraction.customer.phone || "Not provided"} />
                      <Field
                        label="Address"
                        value={extraction.customer.address || "Not provided"}
                      />
                      <Field
                        label="Email / Req Date"
                        value={extraction.customer.requestDate || "Not provided"}
                      />
                      <Field
                        label="Request DD (Due Date)"
                        value={extraction.customer.requestDueDate || "Not specified"}
                      />
                      <Field
                        label="Request Summary"
                        value={extraction.customer.requestSummary || "Not provided"}
                      />
                    </>
                  ) : (
                    <p className="py-4 text-sm text-muted-foreground">
                      No customer information available.
                    </p>
                  )}
                </CardContent>
              ) : null}
            </Card>
          )}

          {/* VIEW MODE 3: PART SUMMARY TABLE (Shown in 'overview' or 'summary' view) */}
          {(focusedSection === "overview" || focusedSection === "summary" || !focusedSection) && (
            <Card
              id="section-summary"
              className="scroll-mt-28 overflow-hidden border-primary/30 shadow-2xs"
            >
              <div className="flex items-center justify-between bg-[#1e3a5f] px-4 py-3 text-white sm:px-6">
                <div className="flex items-center gap-2">
                  <TableProperties className="size-4" />
                  <h2 className="text-base font-bold tracking-wide uppercase sm:text-lg">
                    PART SUMMARY
                  </h2>
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={handleExportCsv}
                    className="border-white/30 bg-white/10 text-white hover:bg-white/20 h-7 text-xs font-semibold gap-1.5"
                  >
                    <FileSpreadsheet className="size-3.5" /> Export Odoo CSV
                  </Button>
                  <Badge
                    variant="outline"
                    className="border-white/30 bg-white/10 text-xs text-white"
                  >
                    {summaryRows.length} Line Item{summaryRows.length === 1 ? "" : "s"} extracted
                  </Badge>
                </div>
              </div>

              {sowParts.length > 0 ? (
                <div className="flex flex-wrap items-center gap-3 border-b border-border bg-amber-50/60 px-4 py-2.5 text-xs dark:bg-amber-950/20 sm:px-6">
                  <span className="font-semibold">
                    Surface areas for {sowParts.length} part{sowParts.length === 1 ? "" : "s"} are
                    estimated from the scope-of-work sizes.
                  </span>
                  <span className="flex items-center gap-2">
                    <Label htmlFor="global-bent" className="text-xs">
                      Optional flange allowance, all parts (1.00 = none)
                    </Label>
                    <Input
                      id="global-bent"
                      type="number"
                      min={1}
                      max={3}
                      step={0.01}
                      className="h-7 w-20"
                      value={globalBentInput}
                      onChange={(e) => setGlobalBentInput(e.target.value)}
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-7 text-xs"
                      onClick={applyGlobalBent}
                    >
                      Apply
                    </Button>
                  </span>
                  <span className="text-muted-foreground">
                    Parts with a manual override keep their own value.
                  </span>
                </div>
              ) : null}

              <CardContent className="p-0">
                {/* Table Layout - Wide and responsive with no horizontal scrolling on 1024px+ viewports */}
                <div className="w-full overflow-x-auto">
                  <table className="w-full table-fixed border-collapse text-left text-sm xl:text-base">
                    <colgroup>
                      <col className="w-[3%]" />
                      <col className="w-[11%]" />
                      <col className="w-[19%]" />
                      <col className="w-[5%]" />
                      <col className="w-[11%]" />
                      <col className="w-[14%]" />
                      <col className="w-[5%]" />
                      <col className="w-[10%]" />
                      <col className="w-[8%]" />
                      <col className="w-[5%]" />
                      <col className="w-[9%]" />
                    </colgroup>
                    <thead>
                      <tr className="border-b border-slate-300 bg-slate-100/90 font-bold text-slate-800 dark:border-border dark:bg-muted/80 dark:text-slate-200">
                        <th className="border-r border-slate-300 px-1 py-3 text-center">#</th>
                        <th className="border-r border-slate-300 px-2 py-3">Part Number</th>
                        <th className="border-r border-slate-300 px-2 py-3">Name / Description</th>
                        <th className="border-r border-slate-300 px-1.5 py-3 text-center">Rev</th>
                        <th className="border-r border-slate-300 px-2 py-3 text-right">
                          SI / Unit
                        </th>
                        <th className="border-r border-slate-300 px-2 py-3">Work Type</th>
                        <th
                          className="border-r border-slate-300 px-1.5 py-3 text-center"
                          title="Part marking (laser engraving after coating)"
                        >
                          Mark
                        </th>
                        <th className="border-r border-slate-300 px-2 py-3">Price Model</th>
                        <th className="border-r border-slate-300 px-2 py-3 text-right">
                          <span className="inline-flex items-center justify-end gap-1">
                            Price / Unit <PriceModelInfo />
                          </span>
                        </th>
                        <th className="border-r border-slate-300 px-1.5 py-3 text-right">Qty</th>
                        <th className="px-2 py-3 text-right">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {summaryRows.length > 0 ? (
                        summaryRows.map((row, idx) => (
                          <tr
                            key={row.id}
                            onClick={() => onSelectSection?.(row.id)}
                            className={`group cursor-pointer border-b border-slate-200 transition-colors hover:bg-primary/10 ${
                              idx % 2 ? "bg-slate-100/70 dark:bg-muted/40" : "bg-white dark:bg-card"
                            }`}
                          >
                            <td className="border-r border-slate-200 px-1 py-3.5 text-center text-muted-foreground font-medium">
                              {row.num}
                            </td>
                            <td className="border-r border-slate-200 px-2 py-3.5 font-bold text-foreground">
                              <span className="underline decoration-dotted underline-offset-4 group-hover:text-primary">
                                {row.partNumber}
                              </span>
                            </td>
                            <td className="border-r border-slate-200 px-2 py-3.5">
                              <div className="font-semibold text-foreground truncate">
                                {row.name}
                              </div>
                              {row.summary ? (
                                <div className="mt-0.5 line-clamp-1 text-xs text-muted-foreground">
                                  {row.summary}
                                </div>
                              ) : null}
                            </td>
                            <td className="border-r border-slate-200 px-1.5 py-3.5 text-center font-mono text-xs">
                              {row.revision}
                            </td>
                            <td
                              className="border-r border-slate-200 px-2 py-3.5 text-right tabular-nums"
                              title={row.areaTitle}
                            >
                              {row.area}
                              {row.areaSf ? <span className="block">{row.areaSf}</span> : null}
                              {row.areaTag ? (
                                <span className="block text-[10px] font-normal text-muted-foreground">
                                  {row.areaTag}
                                </span>
                              ) : null}
                            </td>
                            <td className="border-r border-slate-200 px-2 py-3.5">
                              <span className="inline-block rounded border border-amber-500/20 bg-amber-500/10 px-1.5 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-400">
                                {row.workType}
                              </span>
                            </td>
                            <td
                              className="border-r border-slate-200 px-1.5 py-3.5 text-center"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                aria-label={`Part marking for ${row.partNumber ?? `line ${row.num}`}`}
                                checked={parts[idx]?.partMark === true}
                                onChange={(e) => onPatchPart?.(idx, { partMark: e.target.checked })}
                                className="size-4 cursor-pointer accent-[#14532d]"
                              />
                            </td>
                            <td className="border-r border-slate-200 px-1.5 py-2.5">
                              <PricingModel
                                variant="cell"
                                part={parts[idx]!}
                                sources={sources[idx]}
                                loading={sourcesLoading}
                                hasPurchaseOrder={Boolean(extraction?.purchaseOrder)}
                                purchaseOrder={extraction?.purchaseOrder}
                                qpUnitPrice={pricing?.results[idx]?.estimatedPricePerUnit ?? null}
                                poDocuments={poDocuments}
                                onPatch={(patch) => onPatchPart?.(idx, patch)}
                              />
                            </td>
                            <td className="border-r border-slate-200 px-2 py-3.5 text-right font-semibold tabular-nums">
                              {row.pricePerUnit}
                            </td>
                            <td className="border-r border-slate-200 px-1.5 py-3.5 text-right tabular-nums">
                              {row.qty}
                            </td>
                            <td className="px-2 py-3.5 text-right font-bold tabular-nums text-primary">
                              {row.total}
                            </td>
                          </tr>
                        ))
                      ) : (
                        <tr>
                          <td
                            colSpan={11}
                            className="py-8 text-center text-muted-foreground text-sm"
                          >
                            No parts extracted yet. Upload drawings or email text to run extraction.
                          </td>
                        </tr>
                      )}
                    </tbody>
                    <tfoot>
                      {pricing?.chemFilm?.requested ? (
                        <>
                          <tr className="border-t border-slate-300 bg-slate-50/60 text-xs dark:bg-muted/20">
                            <td colSpan={10} className="px-2 py-2 text-right font-semibold">
                              Other charges: Chem Film
                            </td>
                            <td className="px-2 py-2 text-right tabular-nums">
                              {formatMoney(pricing.chemFilm.subtotal)}
                            </td>
                          </tr>
                        </>
                      ) : null}
                      {(pricing?.lotFees?.items ?? []).map((item) => (
                        <tr
                          key={item.description}
                          className="border-t border-slate-300 bg-slate-50/60 text-xs dark:bg-muted/20"
                        >
                          <td colSpan={10} className="px-2 py-2 text-right font-semibold">
                            Other charges: {item.description}
                            <span className="ml-1 font-normal text-muted-foreground">
                              ({formatMoney(item.groupTotal)} of {formatMoney(item.minimum)}{" "}
                              minimum)
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">
                            {formatMoney(item.fee)}
                          </td>
                        </tr>
                      ))}
                      {pricing?.partMarking?.required && pricing.partMarking.charge > 0 ? (
                        <tr className="border-t border-slate-300 bg-slate-50/60 text-xs dark:bg-muted/20">
                          <td colSpan={10} className="px-2 py-2 text-right font-semibold">
                            Other charges: Part Marking
                            <span className="ml-1 font-normal text-muted-foreground">
                              ({pricing.partMarking.units} units,{" "}
                              {formatMoney(pricing.partMarking.minimumCharge)} minimum)
                            </span>
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">
                            {formatMoney(pricing.partMarking.charge)}
                          </td>
                        </tr>
                      ) : null}
                      {pricing?.certificateOfConformance?.required &&
                      pricing.certificateOfConformance.rate > 0 ? (
                        <tr className="border-t border-slate-300 bg-slate-50/60 text-xs dark:bg-muted/20">
                          <td colSpan={10} className="px-2 py-2 text-right font-semibold">
                            Certificate of conformance (required by customer)
                          </td>
                          <td className="px-2 py-2 text-right tabular-nums">
                            {formatMoney(pricing.certificateOfConformance.charge)}
                          </td>
                        </tr>
                      ) : null}
                      <tr className="border-t-2 border-slate-300 bg-slate-50/80 dark:border-border dark:bg-muted/30">
                        <td colSpan={9} className="px-2 py-3.5 text-right font-bold tracking-wide">
                          TOTAL
                        </td>
                        <td className="border-r border-slate-200 px-1.5 py-3.5 text-right font-bold tabular-nums text-muted-foreground">
                          {parts.reduce((sum, p) => sum + (Number(p.quantity) || 0), 0)} pcs
                        </td>
                        <td className="px-2 py-3.5 text-right text-base font-black tabular-nums text-primary">
                          {pricing
                            ? formatMoney(pricing.quoteTotal)
                            : pricingError
                              ? "Unavailable"
                              : "Pending"}
                        </td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                {quoteNotes.length > 0 ? (
                  <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50/60 p-3 text-xs dark:border-border dark:bg-muted/20">
                    <div className="mb-1 font-semibold text-foreground">Quote notes</div>
                    <ul className="list-disc space-y-0.5 pl-4 text-muted-foreground">
                      {quoteNotes.map((note) => (
                        <li key={note}>{note}</li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </CardContent>
            </Card>
          )}
        </>
      )}

      {/* Navigation Buttons: all actions sit on the left, next to Back */}
      <div className="flex flex-wrap items-center gap-3 pt-2">
        <Button variant="outline" onClick={onBack} className="gap-2">
          <ArrowLeft className="size-4" /> Back to Input
        </Button>
        {!hasExtractedParts ? (
          <Button variant="default" onClick={handleRunExtraction} className="gap-2">
            <ArrowLeft className="size-4" /> Run Extraction
          </Button>
        ) : null}
        <Button onClick={onContinue} className="gap-2 bg-primary" disabled={!hasExtractedParts}>
          Continue to Odoo Cross-Check <ArrowRight className="size-4" />
        </Button>
      </div>
    </div>
  );
}
