import { NextRequest, NextResponse } from "next/server";
import {
  addMemory,
  deleteMemory,
  getMemoryBackend,
  listMemories,
  mergeMemories,
  saveAllMemories,
} from "@/lib/memory";
import type { MemoryCategory, MemoryFact } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const memories = await listMemories();
    return NextResponse.json({
      memories,
      backend: getMemoryBackend(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json()) as {
      fact?: string;
      category?: MemoryCategory;
      syncMemories?: MemoryFact[];
    };

    if (Array.isArray(body.syncMemories)) {
      const current = await listMemories();
      const merged = mergeMemories(current, body.syncMemories);
      await saveAllMemories(merged);
      return NextResponse.json({
        memories: merged,
        backend: getMemoryBackend(),
      });
    }

    const fact = body.fact?.trim();
    if (!fact) {
      return NextResponse.json(
        { error: "Memory fact is required." },
        { status: 400 }
      );
    }

    const result = await addMemory(
      fact,
      body.category || "general",
      "user"
    );
    return NextResponse.json({
      ...result,
      backend: getMemoryBackend(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const idFromQuery = req.nextUrl.searchParams.get("id");
    let idOrQuery = idFromQuery || "";

    if (!idOrQuery) {
      const body = (await req.json().catch(() => ({}))) as {
        idOrQuery?: string;
        id?: string;
      };
      idOrQuery = body.idOrQuery || body.id || "";
    }

    if (!idOrQuery.trim()) {
      return NextResponse.json(
        { error: "Memory id or query is required." },
        { status: 400 }
      );
    }

    const result = await deleteMemory(idOrQuery);
    return NextResponse.json({
      ...result,
      backend: getMemoryBackend(),
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
