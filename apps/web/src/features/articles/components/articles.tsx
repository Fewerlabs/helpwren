"use client";

import {
  articleStatusSchema,
  articleVisibilitySchema,
  type ArticleSummary,
  type Collection,
} from "@helpwren/core";
import {
  ActionButton,
  ActionMenu,
  Badge,
  Button,
  CollectionIcon,
  EmptyState,
  FilterBar,
  Icon,
  QueryTable,
  RowLink,
  SearchField,
  toast,
  useConfirm,
  type DataTableColumn,
  type DataTableKey,
  type FilterDefinition,
  type FilterValue,
  type SelectionBarAction,
} from "@helpwren/design-system";
import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";

import {
  DashboardPage,
  Panel,
  PanelHeader,
  type PageNavIconProps,
  type PageNavItem,
} from "@/features/dashboard";
import { formatTimeAgo } from "@/lib/format-time";
import { useHelpwren } from "@/lib/helpwren-context";
import { useListParams, type ListParamsOptions } from "@/lib/use-list-params";

import {
  ARTICLES_QUERY_KEY,
  collectionHref,
  HELP_PATH,
  newArticleHref,
  NO_COLLECTION,
  useArticleCounts,
  useArticlesChanged,
  useCollections,
  useShown,
} from "../hooks/use-articles";
import { useRemoveCollection } from "../hooks/use-remove-collection";
import { ArticleStatusChip } from "./article-status";
import { CollectionDialog } from "./collection-dialog";

/** A collection is reordered as a whole, so all of it is loaded at once, up to this many. */
const COLLECTION_SIZE = 200;

const listOptions: ListParamsOptions = {
  filters: ["status", "tags", "author", "visibility", "featured"],
  pageSizeKey: "articles",
};

const statusFilter: FilterDefinition = {
  id: "status",
  label: "Status",
  icon: "check-circle",
  options: [
    { value: "published", label: "Published" },
    { value: "draft", label: "Draft" },
  ],
};
const visibilityFilter: FilterDefinition = {
  id: "visibility",
  label: "Visibility",
  icon: "eye",
  options: [
    { value: "public", label: "Help center and chat" },
    { value: "in_app", label: "Chat only" },
  ],
};
const featuredFilter: FilterDefinition = {
  id: "featured",
  label: "Featured",
  icon: "star",
  options: [
    { value: "yes", label: "Featured" },
    { value: "no", label: "Not featured" },
  ],
};

/** "Article" for one, "3 articles" for more: how a message names what was changed. */
function named(count: number): string {
  return count === 1 ? "Article" : `${count} articles`;
}

/** The one value of a filter with two choices; both ticked is the same as neither. */
function only(value: FilterValue, id: string): string | undefined {
  const chosen = value[id] ?? [];
  return chosen.length === 1 ? chosen[0] : undefined;
}

/**
 * The dashboard's Help center: collections down the side, and the articles of the one chosen
 * in a table to search, filter and put in order. An article opens in the editor.
 */
export function Articles() {
  const getClient = useHelpwren();
  const collections = useCollections();
  const counts = useArticleCounts();
  const shown = useShown(collections.data);
  const changed = useArticlesChanged();
  const list = useListParams(listOptions);
  // The collection the form is for, or null for a new one, kept as it was when the form opened.
  // Not read from the address, which can stop matching while the form is still on screen:
  // as it closes, or once a save reloads the collections.
  const [editing, setEditing] = useState<{ open: boolean; collection: Collection | null }>({
    open: false,
    collection: null,
  });
  const router = useRouter();
  const confirm = useConfirm();
  const removeCollection = useRemoveCollection();
  const filter = list.filters;
  const status = articleStatusSchema.safeParse(only(filter, "status")).data;
  const visibility = articleVisibilitySchema.safeParse(only(filter, "visibility")).data;
  const featuredOnly = only(filter, "featured");
  const tags = filter.tags ?? [];
  const authorIds = filter.author ?? [];

  // The choices for two of the filters come from the data: the tags in use, and the team.
  // Hooks, because the filter bar and the editor both read them.
  const allTags = useQuery({
    queryKey: [...ARTICLES_QUERY_KEY, "tags"],
    queryFn: () => getClient().articles.tags(),
  }).data;
  const team = useQuery({ queryKey: ["team"], queryFn: () => getClient().agents.list() }).data;
  const filters = useMemo<FilterDefinition[]>(
    () => [
      statusFilter,
      ...(allTags?.length
        ? [
            {
              id: "tags",
              label: "Tag",
              icon: "tag" as const,
              options: allTags.map((tag) => ({ value: tag, label: tag })),
            },
          ]
        : []),
      ...(team?.length
        ? [
            {
              id: "author",
              label: "Author",
              icon: "user" as const,
              options: team.map((member) => ({ value: member.id, label: member.name })),
            },
          ]
        : []),
      visibilityFilter,
      featuredFilter,
    ],
    [allTags, team],
  );

  // What readers answered, shared by every row. A hook, because no one row owns it.
  const feedback = useQuery({
    queryKey: [...ARTICLES_QUERY_KEY, "feedback"],
    queryFn: () => getClient().articles.feedbackTotals(),
  }).data;

  const collection = shown.kind === "collection" ? shown.collection : undefined;
  const collectionId = shown.kind === "none" ? null : collection?.id;
  const shownKey = shown.kind === "collection" ? shown.collection.id : shown.kind;
  const title = shown.kind === "all" ? "All articles" : (collection?.name ?? "Not in a collection");

  // Order is a collection's own, so it can only be changed while all of it is in view.
  const canReorder = Boolean(collection) && !list.narrowed;

  /** A collection's own actions, in the navigation and, on a phone, beside its name. */
  const collectionMenu = (item: Collection) => (
    <ActionMenu
      target={`the ${item.name} collection`}
      className="size-6"
      items={[
        {
          label: "Edit collection",
          icon: "pencil-simple",
          onSelect: () => {
            setEditing({ open: true, collection: item });
          },
        },
        {
          label: "Delete collection",
          icon: "trash",
          destructive: true,
          onSelect: () => void removeCollection(item),
        },
      ]}
    />
  );

  const nav: PageNavItem[] = [
    {
      href: HELP_PATH,
      label: "All articles",
      icon: "file-text",
      count: counts?.total,
      active: shown.kind === "all",
    },
    ...(collections.data ?? []).map((item) => ({
      href: collectionHref(item.slug),
      label: item.name,
      icon: (props: PageNavIconProps) => <CollectionIcon name={item.icon} {...props} />,
      count: item.articleCount,
      active: collection?.id === item.id,
      group: "Collections",
      actions: collectionMenu(item),
    })),
    ...(counts && counts.uncategorised > 0
      ? [
          {
            href: collectionHref(NO_COLLECTION),
            label: "Not in a collection",
            icon: "folder" as const,
            count: counts.uncategorised,
            active: shown.kind === "none",
            group: "Collections",
          },
        ]
      : []),
  ];

  // The ticked rows belong to the list they were ticked in: another collection, search, filter
  // or page starts with none.
  const scope = JSON.stringify([shownKey, list.query, filter, list.page]);
  const [ticked, setTicked] = useState<{ scope: string; keys: DataTableKey[] }>({
    scope,
    keys: [],
  });
  const selectedIds = ticked.scope === scope ? ticked.keys.map(String) : [];
  // While a change to the ticked rows runs.
  const [working, setWorking] = useState(false);

  /** Runs one change to some articles, reloads the lists, and says what happened. */
  async function run(change: () => Promise<string | null>, failure: string) {
    try {
      const done = await change();
      await changed();
      setTicked({ scope, keys: [] });
      if (done) toast.success(done);
    } catch {
      toast.error(failure);
    }
  }

  function publish(ids: string[]) {
    return run(async () => {
      const { changed: count } = await getClient().articles.publishMany(ids);
      const left = ids.length - count;
      if (left > 0) {
        toast.error(
          ids.length === 1
            ? "Choose a collection first. A published article has to be in one."
            : `${named(left)} in no collection ${left === 1 ? "was" : "were"} left as ${left === 1 ? "a draft" : "drafts"}.`,
        );
      }
      return count > 0 ? `${named(count)} published` : null;
    }, "That did not work. Try again.");
  }

  async function unpublish(ids: string[]) {
    const one = ids.length === 1;
    const confirmed = await confirm({
      title: one ? "Unpublish this article?" : `Unpublish ${ids.length} articles?`,
      description: one
        ? "It goes back to a draft. Visitors can no longer read it, and links to it stop working until it is published again."
        : "They go back to drafts. Visitors can no longer read them, and links to them stop working until they are published again.",
      confirmLabel: "Unpublish",
      icon: "eye-slash",
    });
    if (!confirmed) return;
    await run(async () => {
      const { changed: count } = await getClient().articles.unpublishMany(ids);
      return count > 0 ? `${named(count)} unpublished` : null;
    }, "That did not work. Try again.");
  }

  function feature(article: ArticleSummary) {
    const featured = !article.featured;
    return run(async () => {
      const result = await getClient().articles.update(article.id, { featured });
      if (!result.ok) throw new Error(result.reason);
      return featured ? "Article featured" : "Article no longer featured";
    }, "That did not work. Try again.");
  }

  function move(ids: string[], target: Collection) {
    return run(
      async () => {
        const { changed: count } = await getClient().articles.moveMany(ids, target.id);
        return count > 0 ? `${named(count)} moved to ${target.name}` : null;
      },
      ids.length === 1
        ? "The article could not be moved. Try again."
        : "The articles could not be moved. Try again.",
    );
  }

  async function remove(ids: string[], name?: string) {
    const one = ids.length === 1;
    const confirmed = await confirm({
      title: one
        ? `Delete ${name ? `"${name}"` : "this article"}?`
        : `Delete ${ids.length} articles?`,
      description: one
        ? "The article is deleted for good, with what readers said about it. Links to it stop working."
        : "The articles are deleted for good, with what readers said about them. Links to them stop working.",
      confirmLabel: "Delete",
      tone: "destructive",
    });
    if (!confirmed) return;
    await run(
      async () => {
        const { changed: count } = await getClient().articles.removeMany(ids);
        return count > 0 ? `${named(count)} deleted` : null;
      },
      one
        ? "The article could not be deleted. Try again."
        : "The articles could not be deleted. Try again.",
    );
  }

  /** A change to the ticked rows: the bar waits while it runs. */
  async function withTicked(change: (ids: string[]) => Promise<void>) {
    setWorking(true);
    await change(selectedIds);
    setWorking(false);
  }

  const bulkActions: SelectionBarAction[] = [
    { label: "Publish", icon: "check-circle", onSelect: () => void withTicked(publish) },
    { label: "Unpublish", icon: "eye-slash", onSelect: () => void withTicked(unpublish) },
    {
      label: "Move to",
      icon: "folder",
      disabled: !collections.data?.some((item) => item.id !== collection?.id),
      choices: (collections.data ?? [])
        .filter((item) => item.id !== collection?.id)
        .map((item) => ({
          label: item.name,
          onSelect: () => void withTicked((ids) => move(ids, item)),
        })),
    },
    {
      label: "Delete",
      icon: "trash",
      destructive: true,
      onSelect: () => void withTicked((ids) => remove(ids)),
    },
  ];

  async function reorder(ids: string[]) {
    try {
      await getClient().articles.reorder(ids);
      await changed();
    } catch {
      toast.error("The articles could not be reordered. Try again.");
    }
  }

  const columns: DataTableColumn<ArticleSummary>[] = [
    {
      id: "title",
      header: "Title",
      rowHeader: true,
      cell: (article) => (
        <RowLink
          asChild
          trailing={
            <>
              {article.featured ? (
                <Icon
                  name="star"
                  weight="fill"
                  label="Featured"
                  className="text-ochre size-3.5 shrink-0"
                />
              ) : null}
              {article.visibility === "in_app" ? (
                <Badge variant="outline" className="shrink-0">
                  Chat only
                </Badge>
              ) : null}
            </>
          }
          description={article.summary}
        >
          <Link href={`${HELP_PATH}/${article.id}`}>{article.title}</Link>
        </RowLink>
      ),
    },
    {
      id: "collection",
      header: "Collection",
      hidden: shown.kind !== "all",
      className: "text-muted-foreground max-lg:hidden",
      headerClassName: "max-lg:hidden",
      cell: (article) => article.collection?.name ?? "None yet",
    },
    {
      id: "status",
      header: "Status",
      cell: (article) => <ArticleStatusChip status={article.status} />,
    },
    {
      id: "helpful",
      header: "Found helpful",
      align: "end",
      className: "text-muted-foreground tabular-nums",
      cell: (article) => {
        const totals = feedback?.[article.id];
        if (!totals) return "No answers yet";
        return `${totals.helpful} of ${totals.helpful + totals.unhelpful}`;
      },
    },
    {
      id: "updated",
      header: "Updated",
      align: "end",
      className: "text-muted-foreground tabular-nums",
      cell: (article) => formatTimeAgo(article.updatedAt),
    },
    {
      id: "actions",
      header: <span className="sr-only">Actions</span>,
      align: "end",
      width: "3rem",
      cell: (article) => {
        const places = (collections.data ?? []).filter(
          (item) => item.id !== article.collection?.id,
        );
        return (
          <ActionMenu
            target={article.title}
            items={[
              {
                label: "Edit",
                icon: "pencil-simple",
                onSelect: () => {
                  router.push(`${HELP_PATH}/${article.id}`);
                },
              },
              article.status === "published"
                ? {
                    label: "Unpublish",
                    icon: "eye-slash",
                    onSelect: () => void unpublish([article.id]),
                  }
                : // Nothing to confirm, so the menu stays up while it runs.
                  { label: "Publish", icon: "check-circle", onSelect: () => publish([article.id]) },
              {
                label: article.featured ? "Unfeature" : "Feature",
                icon: "star",
                onSelect: () => feature(article),
              },
              ...(places.length > 0
                ? [
                    {
                      label: "Move to",
                      icon: "folder" as const,
                      choices: places.map((item) => ({
                        label: item.name,
                        onSelect: () => move([article.id], item),
                      })),
                    },
                  ]
                : []),
              {
                label: "Delete",
                icon: "trash",
                destructive: true,
                onSelect: () => void remove([article.id], article.title),
              },
            ]}
          />
        );
      },
    },
  ];

  // On a phone each article is the title over a line of what else matters, all one link.
  function mobileRow(article: ArticleSummary) {
    return (
      <Link
        href={`${HELP_PATH}/${article.id}`}
        className="hover:bg-muted/50 focus-visible:outline-ring grid min-w-0 gap-1.5 px-3 py-2.5 focus-visible:outline-2 focus-visible:-outline-offset-2"
      >
        <span className="flex items-center gap-1.5">
          <span className="truncate font-medium">{article.title}</span>
          {article.featured ? (
            <Icon
              name="star"
              weight="fill"
              label="Featured"
              className="text-ochre size-3.5 shrink-0"
            />
          ) : null}
        </span>
        <span className="text-muted-foreground flex min-w-0 items-center gap-3 text-xs">
          <ArticleStatusChip status={article.status} />
          {article.visibility === "in_app" ? <span className="shrink-0">Chat only</span> : null}
          {shown.kind === "all" ? (
            <span className="min-w-0 truncate">{article.collection?.name ?? "No collection"}</span>
          ) : null}
          <span className="ml-auto shrink-0 tabular-nums">{formatTimeAgo(article.updatedAt)}</span>
        </span>
      </Link>
    );
  }

  return (
    <DashboardPage
      title="Help center"
      navLabel="Collections"
      nav={nav}
      navAction={
        <Button
          variant="ghost"
          size="sm"
          className="text-muted-foreground w-full justify-start px-2"
          onClick={() => {
            setEditing({ open: true, collection: null });
          }}
        >
          <Icon name="plus" />
          New collection
        </Button>
      }
    >
      <Panel aria-label={title} className="h-full">
        <QueryTable
          queryKey={[...ARTICLES_QUERY_KEY, "list", shownKey, list.query, filter]}
          queryFn={({ page, pageSize }) =>
            getClient().articles.list({
              collectionId,
              status,
              visibility,
              featured: featuredOnly === undefined ? undefined : featuredOnly === "yes",
              tags,
              authorIds,
              search: list.query,
              page,
              pageSize: collection ? COLLECTION_SIZE : pageSize,
            })
          }
          // A collection shows all its articles at once, to drag into order.
          pagination={collection ? "none" : "pages"}
          page={list.page}
          onPageChange={list.setPage}
          pageSize={list.pageSize}
          onPageSizeChange={list.setPageSize}
          noun={{ one: "article", other: "articles" }}
          caption={title}
          density="compact"
          columns={columns}
          getRowKey={(article) => article.id}
          renderMobileRow={mobileRow}
          reorder={
            canReorder
              ? {
                  label: (article) => article.title,
                  onReorder: (keys) => reorder(keys.map(String)),
                }
              : undefined
          }
          selection={{
            label: (article) => article.title,
            selectedKeys: selectedIds,
            onSelectedKeysChange: (keys) => {
              setTicked({ scope, keys });
            },
            actions: bulkActions,
            busy: working,
          }}
          filtered={list.narrowed}
          empty={
            <EmptyState
              scene="first-article"
              size="sm"
              className="py-10"
              title={collection ? "Nothing in this collection yet" : "No articles yet"}
              description="Write the answers to the questions you are asked most. Visitors find them on your help center and in the chat."
              action={
                <Button size="sm" asChild>
                  <Link href={newArticleHref(collection?.slug)}>Write an article</Link>
                </Button>
              }
            />
          }
          messages={{ error: "Articles could not be loaded.", pagination: "Articles pages" }}
          toolbar={({ total, isFetching }) => (
            <>
              <PanelHeader className="justify-between">
                <h2 className="flex min-w-0 items-baseline gap-1.5 font-semibold">
                  <span className="truncate">{title}</span>
                  {total === undefined ? null : (
                    <span className="text-muted-foreground text-xs font-normal tabular-nums">
                      {total}
                    </span>
                  )}
                </h2>
                <div className="flex shrink-0 items-center gap-1.5">
                  <SearchField
                    aria-label="Search articles"
                    placeholder="Search articles"
                    // Quiet, like the inbox search: a tint with no edge.
                    className="bg-muted dark:bg-muted min-h-8 w-64 border-transparent max-lg:w-44 max-sm:hidden"
                    value={list.search}
                    onValueChange={list.setSearch}
                    loading={isFetching && list.query !== ""}
                  />
                  {/* On a phone, where the navigation is a row of names with no menus. */}
                  {collection ? (
                    <span className="md:hidden">{collectionMenu(collection)}</span>
                  ) : null}
                  <ActionButton
                    icon="plus"
                    label="New article"
                    onClick={() => {
                      router.push(newArticleHref(collection?.slug));
                    }}
                  />
                </div>
              </PanelHeader>
              <div className="border-rule flex min-h-11 shrink-0 items-center border-b px-3 py-1.5">
                <FilterBar filters={filters} value={filter} onValueChange={list.setFilters} />
              </div>
            </>
          )}
        />
      </Panel>

      <CollectionDialog
        collection={editing.collection}
        collections={collections.data ?? []}
        open={editing.open}
        onOpenChange={(open) => {
          setEditing((current) => ({ ...current, open }));
        }}
      />
    </DashboardPage>
  );
}
