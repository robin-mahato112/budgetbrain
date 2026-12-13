import { Link, useInRouterContext } from 'react-router-dom';

// Keep in-memory sessions alive when navigating inside the app. Standalone
// panels outside a router still render a usable, accessible link.
export default function AppLink({ href, ...props }) {
  return useInRouterContext() ? <Link to={href} {...props} /> : <a href={href} {...props} />;
}
