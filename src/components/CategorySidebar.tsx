// Renders the sidebar links to Featured, All and each category page
// Reads from admin-managed categories table via listCategories query

interface CategorySidebarProps {
  categories: Array<{
    category: string;
    label: string;
    description: string;
    count: number;
    verifiedCount: number;
    derived?: boolean;
    curated?: boolean;
  }>;
  // Slug of the current category page, or null on the directory
  selectedCategory: string | null;
  // Selects All instead of Featured on the directory
  showAll?: boolean;
}

// No trailing slash: www.convex.dev redirects /components/ to /components
const DIRECTORY_ROOT_HREF = "/components";

// URL of the All list, which shows every component without the Featured
// block or category sections
export const ALL_COMPONENTS_HREF = "/components?show=all";

export function CategorySidebar({
  categories,
  selectedCategory,
  showAll = false,
}: CategorySidebarProps) {
  // Derived and curated categories repeat components that already have a
  // regular category, so the All total counts only regular categories.
  const totalCount = categories.reduce(
    (sum, c) => (c.derived || c.curated ? sum : sum + c.count),
    0,
  );
  const onDirectory = selectedCategory === null;

  const renderItem = (
    href: string,
    label: string,
    count: number | null,
    selected: boolean,
  ) => (
    <li key={href}>
      <a
        href={href}
        aria-current={selected ? "page" : undefined}
        className={`block w-full text-left px-3 py-1.5 rounded-md text-sm transition-colors ${
          selected
            ? "bg-text-primary text-white font-medium"
            : "text-text-secondary hover:bg-bg-secondary hover:text-text-primary"
        }`}
      >
        <span className="flex items-center justify-between">
          <span>{label}</span>
          {count !== null && (
            <span className="text-xs opacity-60">{count}</span>
          )}
        </span>
      </a>
    </li>
  );

  return (
    <nav className="w-full">
      <h2 className="text-xs font-semibold text-text-secondary uppercase tracking-wider mb-3 px-2">
        Categories
      </h2>
      <ul className="space-y-0.5">
        {renderItem(
          DIRECTORY_ROOT_HREF,
          "Featured",
          null,
          onDirectory && !showAll,
        )}
        {renderItem(
          ALL_COMPONENTS_HREF,
          "All",
          totalCount,
          onDirectory && showAll,
        )}
        {categories.map((cat) =>
          renderItem(
            `/components/categories/${cat.category}`,
            cat.label,
            cat.count,
            selectedCategory === cat.category,
          ),
        )}
      </ul>
    </nav>
  );
}
