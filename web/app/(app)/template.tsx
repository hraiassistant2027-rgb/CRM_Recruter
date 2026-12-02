// Перемонтовується при кожному переході — вміст сторінки плавно з'являється
export default function Template({ children }: { children: React.ReactNode }) {
  return <div className="page-in">{children}</div>;
}
