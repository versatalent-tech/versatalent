import { NextRequest, NextResponse } from 'next/server';
import { getBlogPost, updateBlogPost, deleteBlogPost } from '@/lib/db/repositories/blogs';
import type { UpdateBlogPostRequest } from '@/lib/db/types';
import { requireAdmin, verifyAdminAuth } from '@/lib/middleware/auth';
import { revalidatePath } from 'next/cache';

/** Show blog changes on the public pages now, rather than when their hourly cache runs out */
function refreshBlogPages() {
  revalidatePath('/blog');
  revalidatePath('/blog/[id]', 'page');
}

interface RouteParams {
  params: Promise<{ id: string }>;
}

export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const post = await getBlogPost(id);

    // Unpublished drafts are only visible to admins
    if (!post || (!post.is_published && !(await verifyAdminAuth()))) {
      return NextResponse.json(
        { error: 'Blog post not found' },
        { status: 404 }
      );
    }

    return NextResponse.json(post);
  } catch (error) {
    console.error('Error fetching blog post:', error);
    return NextResponse.json(
      { error: 'Failed to fetch blog post' },
      { status: 500 }
    );
  }
}

export async function PUT(request: NextRequest, { params }: RouteParams) {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    const { id } = await params;
    const data: UpdateBlogPostRequest = await request.json();

    const post = await updateBlogPost(id, data);

    if (!post) {
      return NextResponse.json(
        { error: 'Blog post not found' },
        { status: 404 }
      );
    }

    refreshBlogPages();
    return NextResponse.json(post);
  } catch (error: any) {
    console.error('Error updating blog post:', error);

    // Handle unique constraint violation (duplicate slug)
    if (error.code === '23505') {
      return NextResponse.json(
        { error: 'A blog post with this slug already exists' },
        { status: 409 }
      );
    }

    return NextResponse.json(
      { error: 'Failed to update blog post' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: NextRequest, { params }: RouteParams) {
  const denied = await requireAdmin();
  if (denied) return denied;

  try {
    const { id } = await params;
    const deleted = await deleteBlogPost(id);

    if (!deleted) {
      return NextResponse.json(
        { error: 'Blog post not found' },
        { status: 404 }
      );
    }

    refreshBlogPages();
    return NextResponse.json({ success: true });
  } catch (error) {
    console.error('Error deleting blog post:', error);
    return NextResponse.json(
      { error: 'Failed to delete blog post' },
      { status: 500 }
    );
  }
}
