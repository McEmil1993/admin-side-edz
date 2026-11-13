import "./globals.css";
export const metadata = {
  title: "Fish2Dish · Admin",
  description: "Catalog, community and on-device model releases",
};
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
