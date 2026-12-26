import type { Metadata } from "next";
import { BookmarkletCard } from "@/components/BookmarkletCard";
import { FilesManager } from "@/components/FilesManager";

export const metadata: Metadata = { title: "Files" };
export const dynamic = "force-dynamic";

export default function FilesPage() {
  return (
    <div className="files-page">
      <header className="page-head simple-head">
        <div>
          <p className="eyebrow">Files</p>
          <h1>Files</h1>
          <p className="page-sub">Send big files with a share link, and keep the ones you need in your own space.</p>
        </div>
      </header>
      <FilesManager />
      <BookmarkletCard />
    </div>
  );
}
