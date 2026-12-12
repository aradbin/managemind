// The blog's dummy data (src/data/blog.json, from the demo), as the Blog
// module's view models query it.
import blog from "../data/blog.json";

export type BlogPost = {
    slug: string;
    title: string;
    category: string | null;
    category_slug: string | null;
    date: string;
    author: string;
    image: string | null;
    created_at: string;
    description: string;
    meta_title: string | null;
    meta_description: string | null;
    tags: number[];
};

export type BlogCategory = { slug: string; name: string; count: number; posts: string[] };

/** Published posts, newest first (->latest()). */
export const posts = blog.posts as BlogPost[];

/** With their published post counts, newest category first. */
export const categories = blog.categories as BlogCategory[];

export const tags = blog.tags as { id: number; name: string }[];

export const PER_PAGE = 10;

export const RECENT_POSTS = 5;

export const postsOfCategory = (slug: string) => posts.filter((post) => categories.find((category) => category.slug === slug)!.posts.includes(post.slug));

export const postsOfTag = (id: number) => posts.filter((post) => post.tags.includes(id));

export const recentPosts = (except: string | null = null) => posts.filter((post) => post.slug !== except).slice(0, RECENT_POSTS);
