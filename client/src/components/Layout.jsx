import { NavLink, useParams } from 'react-router-dom';

const navItems = [
  { to: '', label: 'Dashboard', end: true },
  { to: 'analysis', label: 'Analysis' },
  { to: 'source', label: 'Source Viewer' },
  { to: 'docs', label: 'API Documentation' },
  { to: 'tests', label: 'Tests' }
];

export default function Layout({ children }) {
  const { id } = useParams();

  return (
    <div className="min-h-screen flex">
      <aside className="w-56 bg-panel border-r border-border flex flex-col">
        <div className="px-4 py-4 border-b border-border">
          <NavLink to="/" className="text-sm font-semibold tracking-wide">
            API Doc Generator
          </NavLink>
        </div>
        {id && (
          <nav className="flex-1 py-2">
            {navItems.map((item) => (
              <NavLink
                key={item.label}
                to={`/projects/${id}/${item.to}`}
                end={item.end}
                className={({ isActive }) =>
                  `block px-4 py-2 text-sm border-l-2 ${
                    isActive
                      ? 'border-accentBlue text-accentBlue bg-surface'
                      : 'border-transparent text-gray-400 hover:text-gray-200 hover:bg-surface'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
        )}
        <div className="px-4 py-3 border-t border-border text-xs text-gray-500">
          <NavLink to="/upload" className="hover:text-gray-300">
            + New project
          </NavLink>
        </div>
      </aside>
      <main className="flex-1 bg-surface overflow-auto">{children}</main>
    </div>
  );
}
