import { Toaster } from 'sonner';
import Despensa from './components/features/Despensa';

function App() {
  return (
    <>
      {/* Configuramos el Toast con estilo oscuro para tu diseño */}
      <Toaster position="top-right" theme="dark" richColors />
      <Despensa />
    </>
  );
}

export default App;
