"use client";

import { CalendarClock, ImageUp, Loader2 } from "lucide-react";
import { useRef, useState, useTransition } from "react";
import { toast } from "sonner";
import { ActionForm, SubmitButton } from "@/components/ui/client";
import { Button, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { saveEntry, uploadSiteImage } from "../../actions";

type Entry = { id: string; title: string; slug: string; sortOrder: number; status: string; data: Record<string, string | undefined> } | null;

function ImageField({ name, label, value, siteUrl }: { name: string; label: string; value?: string; siteUrl: string }) {
  const [url, setUrl] = useState(value ?? "");
  const [pending, start] = useTransition();
  const file = useRef<HTMLInputElement>(null);
  const preview = url.startsWith("/") ? `${siteUrl}${url}` : url;
  return (
    <Field label={label} htmlFor={name} hint="A site path like /images/… or upload a new image.">
      <div className="flex gap-2">
        <Input id={name} name={name} value={url} onChange={(e) => setUrl(e.target.value)} />
        <Button type="button" onClick={() => file.current?.click()} disabled={pending}>
          {pending ? <Loader2 className="animate-spin" /> : <ImageUp />} Upload
        </Button>
        <input suppressHydrationWarning
          ref={file}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            const fd = new FormData();
            fd.set("file", f);
            start(async () => {
              const r = await uploadSiteImage(fd);
              if (r.ok && r.data) {
                setUrl(r.data.url);
                toast.success("Image uploaded");
              } else if (!r.ok) toast.error(r.error);
            });
          }}
        />
      </div>
      {preview && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={preview} alt="" className="mt-2 max-h-48 rounded-lg border border-line object-cover" onError={(e) => ((e.target as HTMLImageElement).style.display = "none")} />
      )}
    </Field>
  );
}

export function EntryEditor({
  type,
  entry,
  companies,
  siteUrl,
}: {
  type: string;
  entry: Entry;
  companies: { slug: string; name: string }[];
  siteUrl: string;
}) {
  const d = entry?.data ?? {};
  const [showSchedule, setShowSchedule] = useState(false);
  const titleLabel = { faq: "Question", director: "Name", setting: "Setting", announcement: "Internal name", gallery: "Caption", document: "Document title", news: "Headline" }[type] ?? "Title";

  return (
    <ActionForm action={saveEntry} redirectTo={entry ? undefined : `/website/${type}/{id}`} className="flex flex-col gap-5">
      <input suppressHydrationWarning type="hidden" name="type" value={type} />
      {entry && <input suppressHydrationWarning type="hidden" name="id" value={entry.id} />}

      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field label={titleLabel} htmlFor="title">
          <Input id="title" name="title" defaultValue={entry?.title} required className={type === "news" ? "h-11 text-md font-medium" : undefined} />
        </Field>
        <Field label="Order" htmlFor="sortOrder" hint="Lower shows first.">
          <Input id="sortOrder" name="sortOrder" type="number" defaultValue={entry?.sortOrder ?? 0} />
        </Field>
      </div>
      {type !== "setting" && (
        <Field label="Web address" htmlFor="slug" hint="Generated from the title if left blank. Changing it breaks old links.">
          <Input id="slug" name="slug" defaultValue={entry?.slug} placeholder="auto" className="font-mono text-sm" />
        </Field>
      )}
      {type === "setting" && <input suppressHydrationWarning type="hidden" name="slug" value={entry?.slug ?? ""} />}

      {type === "news" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Publish date" htmlFor="publishDate">
              <Input id="publishDate" name="publishDate" type="date" defaultValue={d.publishDate ?? new Date().toISOString().slice(0, 10)} required />
            </Field>
            <Field label="Company" htmlFor="companyId">
              <Select id="companyId" name="companyId" defaultValue={d.companyId ?? ""}>
                <option value="">Group</option>
                {companies.map((c) => (
                  <option key={c.slug} value={c.slug}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <ImageField name="imageUrl" label="Cover image" value={d.imageUrl} siteUrl={siteUrl} />
          <Field label="Excerpt" htmlFor="excerpt" hint="One or two sentences shown on cards and in search results.">
            <Textarea id="excerpt" name="excerpt" defaultValue={d.excerpt} className="min-h-20" required />
          </Field>
          <Field label="Article" htmlFor="content" hint="Separate paragraphs with a blank line. Links: [text](/path).">
            <Textarea id="content" name="content" defaultValue={d.content} className="min-h-96 font-[450] leading-7" required />
          </Field>
        </>
      )}

      {type === "gallery" && (
        <>
          <ImageField name="url" label="Image" value={d.url} siteUrl={siteUrl} />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Company" htmlFor="companyName">
              <Input id="companyName" name="companyName" defaultValue={d.companyName} required list="company-names" />
              <datalist id="company-names">
                {companies.map((c) => (
                  <option key={c.slug} value={c.name} />
                ))}
              </datalist>
            </Field>
            <Field label="Site" htmlFor="site">
              <Input id="site" name="site" defaultValue={d.site} />
            </Field>
            <Field label="Mineral" htmlFor="mineral">
              <Input id="mineral" name="mineral" defaultValue={d.mineral} />
            </Field>
            <Field label="Properties" htmlFor="properties">
              <Input id="properties" name="properties" defaultValue={d.properties} />
            </Field>
          </div>
          <Field label="Description" htmlFor="description">
            <Textarea id="description" name="description" defaultValue={d.description} />
          </Field>
        </>
      )}

      {type === "document" && (
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Document type" htmlFor="docType">
            <Select id="docType" name="docType" defaultValue={d.docType ?? "Investor Report"}>
              {["Geological Report", "License", "Concession Paper", "Financial Summary", "Map", "Investor Report"].map((x) => (
                <option key={x}>{x}</option>
              ))}
            </Select>
          </Field>
          <Field label="On the website" htmlFor="access" hint="'On request' sends visitors to the request form, which creates a lead.">
            <Select id="access" name="access" defaultValue={d.access ?? "request"}>
              <option value="request">On request (recommended for confidential)</option>
              <option value="view">View only</option>
              <option value="download">Download</option>
            </Select>
          </Field>
          <Field label="File address" htmlFor="url" hint="/documents/… or # for on request" className="sm:col-span-2">
            <Input id="url" name="url" defaultValue={d.url ?? "#"} />
          </Field>
          <Field label="Company" htmlFor="companyId">
            <Select id="companyId" name="companyId" defaultValue={d.companyId ?? ""}>
              <option value="">Group</option>
              {companies.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}

      {type === "faq" && (
        <>
          <Field label="Answer" htmlFor="answer">
            <Textarea id="answer" name="answer" defaultValue={d.answer} className="min-h-40" required />
          </Field>
          <Field label="Group" htmlFor="category">
            <Input id="category" name="category" defaultValue={d.category ?? "General"} />
          </Field>
        </>
      )}

      {type === "director" && (
        <>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Role" htmlFor="role">
              <Input id="role" name="role" defaultValue={d.role} required />
            </Field>
            <Field label="Motto" htmlFor="motto">
              <Input id="motto" name="motto" defaultValue={d.motto} />
            </Field>
          </div>
          <ImageField name="photoUrl" label="Photo" value={d.photoUrl} siteUrl={siteUrl} />
          <Field label="Bio" htmlFor="bio" hint="Role-scoped. Avoid claims that can't be verified.">
            <Textarea id="bio" name="bio" defaultValue={d.bio} />
          </Field>
        </>
      )}

      {type === "announcement" && (
        <>
          <Field label="Banner text" htmlFor="text" hint="Under 160 characters.">
            <Input id="text" name="text" defaultValue={d.text} maxLength={160} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Link (optional)" htmlFor="link">
              <Input id="link" name="link" defaultValue={d.link} placeholder="/news/…" />
            </Field>
            <Field label="Show until" htmlFor="until">
              <Input id="until" name="until" type="date" defaultValue={d.until} />
            </Field>
          </div>
        </>
      )}

      {type === "setting" && (
        <Field label="Value" htmlFor="value" hint="Used everywhere this detail appears on the site: footer, contact page, structured data.">
          <Input id="value" name="value" defaultValue={d.value} required />
        </Field>
      )}

      <div className="sticky bottom-0 -mx-4 -mb-4 flex flex-wrap items-center gap-2 border-t border-line bg-surface/95 px-4 py-3 backdrop-blur">
        <SubmitButton name="intent" value="publish" pendingLabel="Publishing…">
          Publish
        </SubmitButton>
        <SubmitButton name="intent" value="draft" variant="secondary" pendingLabel="Saving…">
          Save draft
        </SubmitButton>
        {showSchedule ? (
          <span className="flex items-center gap-2">
            <Input name="scheduleAt" type="datetime-local" className="w-56" aria-label="Publish at (Pakistan time)" />
            <SubmitButton name="intent" value="schedule" variant="secondary">
              Schedule
            </SubmitButton>
          </span>
        ) : (
          <Button type="button" variant="ghost" onClick={() => setShowSchedule(true)}>
            <CalendarClock /> Schedule…
          </Button>
        )}
      </div>
    </ActionForm>
  );
}
