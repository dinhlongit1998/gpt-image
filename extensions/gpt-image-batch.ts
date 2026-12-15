import { Buffer } from "node:buffer";
import { mkdir, mkdtemp, open, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import type { ExtensionAPI } from "@oh-my-pi/pi-coding-agent";

const IMAGE_ENDPOINT = "https://chatgpt.com/backend-api/codex/images";
const CODEX_CLIENT_VERSION = "0.177.4";
const REQUEST_TIMEOUT_MS = 300_000;
const MAX_REFERENCE_BYTES = 50_000_000;

type ImageOutput = {
  path: string;
  format: "png" | "jpeg" | "webp";
  bytes: number;
  reportedModel: string | null;
  reportedQuality: string | null;
  reportedSize: string | null;
  reportedBackground: string | null;
  actualSize: string | null;
};

type JobResult = {
  index: number;
  status: "pending" | "succeeded" | "failed" | "cancelled";
  requestedModel: string;
  operation: "generation" | "edit";
  referenceCount: number;
  reportedModel: string | null;
  usage: {
    input_tokens?: number;
    output_tokens?: number;
    total_tokens?: number;
    input_tokens_details?: { text_tokens?: number; image_tokens?: number };
    output_tokens_details?: { text_tokens?: number; image_tokens?: number };
  } | null;
  warnings: string[];
  requestStartedAt: string | null;
  requestFinishedAt: string | null;
  finishedAt: string | null;
  httpStatus: number | null;
  outputs: ImageOutput[];
  error: string | null;
};

function imageFormat(bytes: Buffer): ImageOutput["format"] | null {
  if (
    bytes.length >= 8 &&
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) return "png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "jpeg";
  }
  if (
    bytes.length >= 12 &&
    bytes.toString("ascii", 0, 4) === "RIFF" &&
    bytes.toString("ascii", 8, 12) === "WEBP"
  ) return "webp";
  return null;
}

function referenceMime(bytes: Buffer): string | null {
  const format = imageFormat(bytes);
  if (format) return `image/${format}`;
  const header = bytes.toString("ascii", 0, 6);
  return header === "GIF87a" || header === "GIF89a" ? "image/gif" : null;
}

async function referenceImageUrl(source: string, cwd: string, signal?: AbortSignal): Promise<string> {
  if (/^https?:/i.test(source)) {
    const url = new URL(source);
    if (!url.hostname || url.username || url.password) throw new Error("Invalid reference URL.");
    // The image backend fetches URLs; never send Codex credentials to a reference host.
    return url.href;
  }
  if (/^data:/i.test(source)) {
    const match = /^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/]+={0,2})$/.exec(source);
    if (!match || match[2].length % 4 !== 0 || match[2].length > Math.ceil(MAX_REFERENCE_BYTES / 3) * 4) {
      throw new Error("Invalid reference data URL.");
    }
    const bytes = Buffer.from(match[2], "base64");
    if (bytes.length > MAX_REFERENCE_BYTES || referenceMime(bytes) !== match[1]) {
      throw new Error("Invalid reference image.");
    }
    return source;
  }
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(source)) throw new Error("Unsupported reference URL.");
  const file = await open(resolve(cwd, source), "r");
  try {
    const stat = await file.stat();
    if (!stat.isFile() || stat.size > MAX_REFERENCE_BYTES) throw new Error("Invalid reference file.");
    const bytes = await file.readFile({ signal });
    const mime = referenceMime(bytes);
    if (!mime || bytes.length > MAX_REFERENCE_BYTES) throw new Error("Invalid reference image.");
    return `data:${mime};base64,${bytes.toString("base64")}`;
  } finally {
    await file.close();
  }
}

function matchesRequestedModel(reported: string, requested: string): boolean {
  if (reported === requested) return true;
  const suffix = reported.slice(requested.length);
  return reported.startsWith(requested) && /^-\d{4}-\d{2}-\d{2}$/.test(suffix);
}

export default function (pi: ExtensionAPI) {
  const z = pi.zod;
  const parameters = z.object({
    jobs: z.array(z.object({
      prompt: z.string().min(1),
      reference_images: z.array(z.string().min(1)).optional()
        .describe("For text-only generation use [] or omit. For edits supply ordered local PNG/JPEG/WebP/GIF paths, HTTP(S) URLs, or base64 image data URLs."),
    })).min(1).max(50),
    concurrency: z.number().int().min(1).max(10).default(5),
    quality: z.enum(["auto", "low", "medium", "high"]).default("high"),
    size: z.string().regex(/^(auto|[1-9]\d{0,4}x[1-9]\d{0,4})$/).default("auto")
      .describe("Requested pixel dimensions, e.g. 1536x1024, or auto. The server may choose a different size."),
    background: z.enum(["auto", "opaque", "transparent"]).default("auto"),
    model: z.enum(["gpt-image-2-codex", "gpt-image-2.6-sunburst", "gpt-image-2.6-flare"])
      .default("gpt-image-2-codex"),
    output_dir: z.string().min(1).optional(),
  });
  const jwtSchema = z.object({
    "https://api.openai.com/auth": z.object({
      chatgpt_account_id: z.string().min(1).regex(/^[A-Za-z0-9_-]+$/),
    }),
  });
  const modelSchema = z.string().regex(/^gpt-image-[a-z0-9.-]{1,100}$/).nullable().optional();
  const metadata = {
    model: modelSchema,
    quality: z.enum(["auto", "low", "medium", "high"]).nullable().optional(),
    size: z.string().regex(/^(auto|[1-9]\d{0,4}x[1-9]\d{0,4})$/).nullable().optional(),
    background: z.enum(["auto", "opaque", "transparent"]).nullable().optional(),
  };
  const tokens = z.number().int().min(0).optional();
  const tokenDetails = z.object({ text_tokens: tokens, image_tokens: tokens }).optional();
  const responseSchema = z.object({
    ...metadata,
    usage: z.object({
      input_tokens: tokens,
      output_tokens: tokens,
      total_tokens: tokens,
      input_tokens_details: tokenDetails,
      output_tokens_details: tokenDetails,
    }).nullable().optional(),
    data: z.array(z.object({ ...metadata, b64_json: z.string().min(1) })),
  });

  pi.registerTool({
    name: "gpt_image_batch",
    label: "GPT Image Batch",
    description: "Generate or edit 1–50 images via the official Codex image endpoints using existing Codex OAuth. " +
      "Defaults to five concurrent requests and gpt-image-2-codex; also accepts gpt-image-2.6-sunburst and gpt-image-2.6-flare. " +
      "Optional per-job reference_images accept local PNG/JPEG/WebP/GIF files or HTTP(S)/data URLs. " +
      "Request high quality by default. Quality, size and background are not guaranteed. Check output metadata and job warnings. " +
      "Valid images are saved even on a reported model mismatch; disclose the warning. No masks, retries or fallback. " +
      "Saves images and a manifest in a unique batch directory. Returns all successes and failures; " +
      "a null reportedModel means the server did not identify the model, not independently verified identity.",
    parameters,
    async execute(_toolCallId, params, signal, _onUpdate, ctx) {
      const startedAt = new Date().toISOString();
      const requested = { quality: params.quality, size: params.size, background: params.background };
      const results: JobResult[] = params.jobs.map((_job, index) => ({
        index,
        status: "pending",
        requestedModel: params.model,
        operation: params.jobs[index].reference_images?.length ? "edit" : "generation",
        referenceCount: params.jobs[index].reference_images?.length ?? 0,
        reportedModel: null,
        usage: null,
        warnings: [],
        requestStartedAt: null,
        requestFinishedAt: null,
        finishedAt: null,
        httpStatus: null,
        outputs: [],
        error: null,
      }));
      let batchDir: string | null = null;
      let batchError: string | null = null;
      let activeRequests = 0;
      let maxObservedConcurrency = 0;
      let nextJob = 0;

      const failPending = (message: string) => {
        for (const result of results) {
          if (result.status !== "pending") continue;
          result.status = signal?.aborted ? "cancelled" : "failed";
          result.error = signal?.aborted ? "Cancelled before request dispatch." : message;
          result.finishedAt = new Date().toISOString();
        }
      };

      try {
        const outputRoot = resolve(ctx.cwd, params.output_dir ?? "output/imagegen");
        await mkdir(outputRoot, { recursive: true });
        batchDir = await mkdtemp(join(outputRoot, "batch-"));
      } catch {
        batchError = "Cannot create output batch directory.";
        failPending(batchError);
      }

      let token: string | undefined;
      let accountId: string | undefined;
      if (batchDir && !signal?.aborted) {
        try {
          const carrier = ctx.modelRegistry.find("openai-codex", "gpt-6-luna");
          if (!carrier) throw new Error("Missing Codex credential carrier.");
          // Resolve once through the host credential manager; never read or mutate auth files.
          token = await ctx.modelRegistry.getApiKey(carrier, undefined, { signal });
          if (!token || !/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token)) {
            throw new Error("A Codex OAuth JWT is required.");
          }
          const payload: unknown = JSON.parse(Buffer.from(token.split(".")[1], "base64url").toString("utf8"));
          const claims = jwtSchema.safeParse(payload);
          if (!claims.success) throw new Error("Missing ChatGPT account claim.");
          accountId = claims.data["https://api.openai.com/auth"].chatgpt_account_id;
        } catch {
          // Credential-manager and JSON errors can contain secrets. Never return their messages.
          batchError = signal?.aborted
            ? "Cancelled while resolving Codex OAuth."
            : "Unable to resolve a valid existing Codex OAuth JWT and ChatGPT account ID. No API-key fallback was attempted.";
          failPending(batchError);
          token = undefined;
        }
      }

      if (batchDir && token && accountId && !signal?.aborted) {
        const directory = batchDir;
        const authorization = `Bearer ${token}`;
        const chatgptAccountId = accountId;

        const runJob = async (index: number) => {
          const result = results[index];
          const images: { image_url: string }[] = [];
          try {
            for (const source of params.jobs[index].reference_images ?? []) {
              signal?.throwIfAborted();
              images.push({ image_url: await referenceImageUrl(source, ctx.cwd, signal) });
            }
          } catch {
            result.status = signal?.aborted ? "cancelled" : "failed";
            result.error = signal?.aborted
              ? "Cancelled while loading reference images."
              : "Cannot load reference images. Use readable PNG/JPEG/WebP/GIF files up to 50 MB, HTTP(S) URLs without embedded credentials, or valid base64 image data URLs. No image request was sent.";
            result.finishedAt = new Date().toISOString();
            return;
          }
          const controller = new AbortController();
          let timedOut = false;
          const abort = () => controller.abort();
          signal?.addEventListener("abort", abort, { once: true });
          if (signal?.aborted) controller.abort();
          if (controller.signal.aborted) {
            signal?.removeEventListener("abort", abort);
            result.status = "cancelled";
            result.error = "Cancelled before request dispatch.";
            result.finishedAt = new Date().toISOString();
            return;
          }
          const deadline = setTimeout(() => {
            timedOut = true;
            controller.abort();
          }, REQUEST_TIMEOUT_MS);
          let responseData: unknown;
          result.requestStartedAt = new Date().toISOString();
          activeRequests++;
          maxObservedConcurrency = Math.max(maxObservedConcurrency, activeRequests);
          try {
            const response = await fetch(`${IMAGE_ENDPOINT}/${result.operation === "edit" ? "edits" : "generations"}`, {
              method: "POST",
              redirect: "error",
              headers: {
                authorization,
                "chatgpt-account-id": chatgptAccountId,
                "content-type": "application/json",
                accept: "application/json",
                version: CODEX_CLIENT_VERSION,
                originator: "codex_cli_rs",
                "user-agent": `codex_cli_rs/${CODEX_CLIENT_VERSION} (Linux 7.0.0; x86_64) unknown`,
              },
              body: JSON.stringify({
                prompt: params.jobs[index].prompt,
                ...requested,
                model: params.model,
                ...(images.length ? { images } : {}),
              }),
              signal: controller.signal,
            });
            result.httpStatus = response.status;
            if (!response.ok) {
              result.error = `Codex image endpoint returned HTTP ${response.status}. No retry was attempted.`;
              await response.body?.cancel();
            } else {
              responseData = await response.json();
            }
          } catch {
            result.error = signal?.aborted
              ? "Cancelled during image request."
              : timedOut
                ? "Image request exceeded the 300-second deadline. No retry was attempted."
                : "Image request failed or returned invalid JSON. No retry was attempted.";
          } finally {
            result.requestFinishedAt = new Date().toISOString();
            activeRequests--;
            clearTimeout(deadline);
            signal?.removeEventListener("abort", abort);
          }

          if (!result.error) {
            const parsed = responseSchema.safeParse(responseData);
            if (!parsed.success) {
              result.error = "Image endpoint returned an invalid image response.";
            } else {
              const data = parsed.data;
              result.usage = data.usage ?? null;
              result.reportedModel = data.model ?? data.data.find(image => image.model)?.model ?? null;
              if (data.model && !matchesRequestedModel(data.model, params.model)) {
                result.warnings.push(`Model mismatch: requested ${params.model}, endpoint reported ${data.model}.`);
              }
              if (data.data.length === 0) {
                result.error = "Image endpoint returned no images.";
              } else {
                // Retain every successfully saved image even if a later image is invalid or cannot be saved.
                for (let imageIndex = 0; imageIndex < data.data.length; imageIndex++) {
                  const image = data.data[imageIndex];
                  if (image.b64_json.length % 4 !== 0 || !/^[A-Za-z0-9+/]+={0,2}$/.test(image.b64_json)) {
                    result.error ??= "Image endpoint returned invalid base64 image data.";
                    continue;
                  }
                  const bytes = Buffer.from(image.b64_json, "base64");
                  const format = imageFormat(bytes);
                  if (!format) {
                    result.error ??= "Returned image is not a recognized PNG, JPEG, or WebP.";
                    continue;
                  }
                  const reportedModel = image.model ?? data.model ?? null;
                  const reportedQuality = image.quality ?? data.quality ?? null;
                  const reportedSize = image.size ?? data.size ?? null;
                  const reportedBackground = image.background ?? data.background ?? null;
                  const warn = (message: string) => result.warnings.push(`Image ${imageIndex + 1}: ${message}`);
                  let actualSize: string | null = null;
                  try {
                    const { width, height } = await new Bun.Image(bytes).metadata();
                    if (width > 0 && height > 0) actualSize = `${width}x${height}`;
                  } catch {
                    // Metadata failure must not discard an otherwise usable output.
                  }
                  if (!actualSize) warn("Could not read pixel dimensions from the file.");
                  if (!reportedModel) warn("Model not reported; cannot verify the requested model.");
                  if (image.model && image.model !== data.model && !matchesRequestedModel(image.model, params.model)) {
                    warn(`Model mismatch: requested ${params.model}, image reported ${image.model}.`);
                  }
                  if (reportedSize && reportedSize !== "auto" && actualSize && reportedSize !== actualSize) {
                    warn(`Server reported ${reportedSize}, file is ${actualSize}.`);
                  }
                  const check = (key: keyof typeof requested, value: string | null) => {
                    if (requested[key] === "auto" || requested[key] === value) return;
                    const observed = value && value !== "auto" ? `got ${value}` : "not confirmed";
                    warn(`${key}: requested ${requested[key]}, ${observed}.`);
                  };
                  check("quality", reportedQuality);
                  check("size", actualSize ?? reportedSize);
                  check("background", reportedBackground);
                  const filename = `job-${String(index + 1).padStart(3, "0")}-image-${String(imageIndex + 1).padStart(3, "0")}.${format}`;
                  const path = join(directory, filename);
                  try {
                    await writeFile(path, bytes, { flag: "wx" });
                    result.outputs.push({
                      path, format, bytes: bytes.length, reportedModel,
                      reportedQuality, reportedSize, reportedBackground, actualSize,
                    });
                  } catch {
                    result.error ??= "Unable to save a returned image without overwriting an existing file.";
                  }
                }
              }
            }
          }
          result.status = result.error ? (signal?.aborted && result.outputs.length === 0 ? "cancelled" : "failed") : "succeeded";
          result.finishedAt = new Date().toISOString();
        };

        const worker = async () => {
          // Each worker owns one job through reference loading and request completion.
          while (!signal?.aborted && nextJob < params.jobs.length) {
            const index = nextJob++;
            await runJob(index);
          }
        };
        await Promise.all(Array.from({ length: Math.min(params.concurrency, params.jobs.length) }, () => worker()));
      }
      failPending(signal?.aborted ? "Cancelled before request dispatch." : "Image request was not dispatched.");
      // The report never contains prompts, credentials, raw response bodies, or base64 image data.
      const report = {
        clientVersion: CODEX_CLIENT_VERSION,
        requested,
        requestedModel: params.model,
        modelIdentityNote: "reportedModel is null when the server did not identify the model; requestedModel alone is not independent verification of backend identity.",
        concurrency: params.concurrency,
        maxObservedConcurrency,
        startedAt,
        finishedAt: new Date().toISOString(),
        cancelled: signal?.aborted ?? false,
        succeeded: results.filter(result => result.status === "succeeded").length,
        failed: results.filter(result => result.status === "failed").length,
        cancelledJobs: results.filter(result => result.status === "cancelled").length,
        batchDir,
        manifestPath: batchDir ? join(batchDir, "manifest.json") : null,
        error: batchError,
        jobs: results,
      };
      if (batchDir) {
        const path = join(batchDir, "manifest.json");
        try {
          await writeFile(path, JSON.stringify(report, null, 2) + "\n", { flag: "wx" });
        } catch {
          report.manifestPath = null;
          report.error = "Unable to save the batch manifest; successfully saved image paths are preserved in this report.";
        }
      }
      return {
        content: [{ type: "text", text: JSON.stringify(report, null, 2) }],
        details: report,
        isError: report.error !== null || report.failed > 0 || report.cancelledJobs > 0 || report.cancelled,
      };
    },
  });
}
