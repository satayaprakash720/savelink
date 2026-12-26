import type { Metadata } from "next";
import Link from "next/link";
import { AlertCircle, ArrowLeft, Download, FileText, ShieldCheck } from "lucide-react";
import { FileCountdown, PermanentBadge } from "@/components/FileCountdown";
import { formatBytes } from "@/lib/file-policy";
import { getSharedFileByToken } from "@/lib/files";

export const metadata: Metadata = { title: "Shared file" };
export const dynamic = "force-dynamic";

type PageProps = { params: Promise<{ token: string }> };

export default async function SharePage({ params }: PageProps) {
  const { token } = await params;
  const file = getSharedFileByToken(token);

  return (
    <main className="share-page">
      <div className="share-shell">
        <header className="share-top">
          <Link href="/" className="share-brand">
            SaveLink
          </Link>
          <Link href="/" className="btn btn-ghost btn-sm">
            <ArrowLeft size={15} aria-hidden="true" />
            SaveLink home
          </Link>
        </header>

        {file ? (
          <section className="panel share-card" data-testid="share-card">
            <span className="file-icon file-icon-large" aria-hidden="true">
              <FileText size={26} />
            </span>
            <p className="eyebrow">Shared file</p>
            <h1 data-testid="share-file-name">{file.name}</h1>
            <p className="share-meta">
              {formatBytes(file.sizeBytes)}
              <span aria-hidden="true">·</span>
              <span>Shared by {file.uploaderName}</span>
            </p>

            <p className="share-expiry-row">
              {file.expiresAt ? (
                <FileCountdown expiresAt={file.expiresAt} />
              ) : (
                <PermanentBadge testId="share-permanent" />
              )}
            </p>

            <a
              className="btn btn-primary share-download-button"
              href={`/api/share/${token}/download`}
              data-testid="share-download-button"
            >
              <Download size={18} aria-hidden="true" />
              Download file
            </a>

            <p className="share-note">
              <ShieldCheck size={15} aria-hidden="true" />
              No account needed. Downloads stream straight from storage and support resuming with
              HTTP Range requests.
            </p>
          </section>
        ) : (
          <section className="panel share-card" data-testid="share-missing">
            <span className="share-missing-icon" aria-hidden="true">
              <AlertCircle size={28} />
            </span>
            <p className="eyebrow">Link unavailable</p>
            <h1>This share link is invalid or the file has expired.</h1>
            <p className="share-meta">
              Large files are automatically deleted 3 days after upload. Ask the sender for a fresh
              share link, or sign in to SaveLink to check your own files.
            </p>
            <Link href="/" className="btn btn-primary share-download-button">
              Go to SaveLink
            </Link>
          </section>
        )}
      </div>
    </main>
  );
}
