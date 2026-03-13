import { useState, useEffect, useMemo } from 'react';
import { supabase } from '../../supabaseClient';
import { toast } from 'sonner';
import { PieChart, Pie, Cell, ResponsiveContainer } from 'recharts';
import Swal from 'sweetalert2';
import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';

interface Ingrediente {
  id: string;
  nombre: string;
  categoria: string;
  stock_actual: number;
  unidad: string;
  precio_unitario: number;
}

interface Movimiento {
  id: string;
  nombre_ingrediente: string;
  tipo_movimiento: string;
  cantidad_cambiada: number;
  nuevo_stock: number;
  precio_en_momento: number; // El valor monetario que VS Code ahora reconocerá
  categoria: string;
  fecha: string;
}

const CATEGORIAS = ['Pescado', 'Carne', 'Pollo', 'Vegetales', 'Lácteos', 'Huevos', 'Abarrotes', 'Limpieza'];

const getColor = (categoria: string) => {
  const n = categoria.toLowerCase();
  if (n === 'pescado') return '#38bdf8'; // Azul cielo 
  if (n === 'carne') return '#ef4444';    // Rojo intenso 
  if (n === 'pollo') return '#fbbf24';    // Amarillo pollo 
  if (n === 'vegetales') return '#22c55e'; // Verde vegetal 
  if (n === 'lácteos') return '#f8fafc';   // Blanco leche 
  if (n === 'huevos') return '#f97316';    // Naranja yema 
  if (n === 'abarrotes') return '#a855f7'; // Púrpura 
  if (n === 'limpieza') return '#2dd4bf';  // Turquesa limpieza 
  return '#D4AF37'; // Dorado por defecto 
};

const getEmoji = (categoria: string) => {
    
    const n = categoria.toLowerCase();
  if (n === 'carne') return '🥩';
  if (n === 'pescado') return '🐬';
  if (n === 'pollo') return '🐓';
  if (n === 'vegetales') return '🥬';
  if (n === 'lácteos') return '🥛';
  if (n === 'huevos') return '🥚';
  if (n === 'abarrotes') return '🥫';
  if (n === 'limpieza') return '🧽';

};

const getUnidad = (categoria: string) => {
  const n = categoria.toLowerCase();
  // Proteínas y Vegetales se suelen manejar por peso [cite: 2026-03-12]
  if (['carne', 'pescado', 'pollo', 'vegetales'].includes(n)) return 'kg';
  // Los lácteos suelen medirse por volumen [cite: 2026-03-12]
  if (n === 'lácteos') return 'L';
  // El resto se maneja por unidades [cite: 2026-03-12]
  return 'und.';
};

export default function Despensa() {
  // Estado para rastrear qué categorías están cerradas (colapsadas) [cite: 2026-03-12]
    const [categoriasColapsadas, setCategoriasColapsadas] = useState<string[]>([]);

    const toggleCategoria = (cat: string) => {
    setCategoriasColapsadas(prev => 
        prev.includes(cat) 
        ? prev.filter(c => c !== cat) // Si estaba cerrada, la abrimos [cite: 2026-03-12]
        : [...prev, cat]             // Si estaba abierta, la cerramos [cite: 2026-03-12]
    );
    };  
  const [ingredientes, setIngredientes] = useState<Ingrediente[]>([]);
//   const [historial, setHistorial] = useState<Movimiento[]>([]);
  const [nuevoNombre, setNuevoNombre] = useState('');
  const [nuevaCategoria, setNuevaCategoria] = useState(CATEGORIAS[0]);
  const [nuevoPrecio, setNuevoPrecio] = useState('0');
  const [busqueda, setBusqueda] = useState('');
  const [categoriaActiva] = useState('Todos');
  const [soloBajoStock] = useState(false);
//   const [mostrarBitacora, setMostrarBitacora] = useState(true);
  const [loading, setLoading] = useState(true);
  const [haDescargadoPDF, setHaDescargadoPDF] = useState(false);
  const [nuevaCantidad, setNuevaCantidad] = useState(1); // Por defecto entra 1 unidad

  // 2. La definición de FILTRADOS (¡ESTO ES LO QUE FALTA!) [cite: 2026-03-12]
  const filtrados = useMemo(() => 
    ingredientes.filter(i => 
      i.nombre.toLowerCase().includes(busqueda.toLowerCase()) && 
      (categoriaActiva === 'Todos' || i.categoria === categoriaActiva) &&
      (soloBajoStock ? i.stock_actual <= 1 : true)
    ), [ingredientes, busqueda, categoriaActiva, soloBajoStock]);

  // 3. El Capital Real (que también usa la base de datos) [cite: 2026-03-12]
  const capitalReal = useMemo(() => {
    return ingredientes
      .filter(i => CATEGORIAS.includes(i.categoria))
      .reduce((acc, i) => acc + (i.stock_actual * (i.precio_unitario || 0)), 0);
  }, [ingredientes]);

  const fetchStock = async () => {
    const { data } = await supabase.from('ingredientes').select('*').order('created_at', { ascending: false });
    if (data) setIngredientes(data);
    setLoading(false);
  };



  useEffect(() => {
    fetchStock();
   

    const channel = supabase.channel('realtime-chef')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ingredientes' }, () => fetchStock())
      .subscribe();

    return () => { supabase.removeChannel(channel); };
  }, []);

  useEffect(() => {
  const verificarReinicioMensual = () => {
    const hoy = new Date();
    if (hoy.getDate() === 1) {
      const mesActual = `${hoy.getMonth() + 1}-${hoy.getFullYear()}`;
      const ultimoAviso = localStorage.getItem('ultimo_aviso_reinicio');

      if (ultimoAviso !== mesActual) {
        Swal.fire({
          title: 'CIERRE DE MES DETECTADO',
          // ... resto de tu Swal
        }).then((result) => {
          if (result.isConfirmed) {
            exportarHistorialPDF();
            localStorage.setItem('ultimo_aviso_reinicio', mesActual);
          }
        });
      }
    }
  };
  
  if (!loading) { // Solo verificamos cuando ya han cargado los datos iniciales [cite: 2026-03-12]
    verificarReinicioMensual();
  }
}, [loading]); // Se ejecuta solo cuando termina de cargar la base de datos [cite: 2026-03-12]

  const handleAdd = async (e: React.FormEvent) => {
  e.preventDefault();
  if (!nuevoNombre.trim()) return;

  const nombreNormalizado = nuevoNombre.toUpperCase().trim();
  const precioNumerico = parseFloat(nuevoPrecio) || 0;
  const cantidadInput = Math.max(1, nuevaCantidad);

  const { data: existe } = await supabase
    .from('ingredientes')
    .select('*')
    .eq('nombre', nombreNormalizado)
    .single();

  if (existe) {
    // CASO A: El ingrediente ya existe [cite: 2026-03-12]
    const nuevoStock = existe.stock_actual + cantidadInput;
    await supabase.from('ingredientes').update({ stock_actual: nuevoStock }).eq('id', existe.id);
    
    await supabase.from('historial').insert([{
      ingrediente_id: existe.id,
      nombre_ingrediente: nombreNormalizado,
      tipo_movimiento: 'incremento',
      cantidad_cambiada: cantidadInput,
      nuevo_stock: nuevoStock,
      categoria: existe.categoria, // Usamos la categoría que ya tiene el producto [cite: 2026-03-12]
      precio_en_momento: existe.precio_unitario
    }]);

    toast.success(`Suministro: +${cantidadInput} ${nombreNormalizado}`);
  } else {
    // CASO B: Es un ingrediente nuevo [cite: 2026-03-12]
    const { data: nuevoIng } = await supabase
      .from('ingredientes')
      .insert([{ 
          nombre: nombreNormalizado, 
          categoria: nuevaCategoria,
          stock_actual: cantidadInput,
          precio_unitario: precioNumerico
      }])
      .select(); 

    if (nuevoIng && nuevoIng[0]) {
      await supabase.from('historial').insert([{
        ingrediente_id: nuevoIng[0].id,
        nombre_ingrediente: nombreNormalizado,
        tipo_movimiento: 'incremento',
        cantidad_cambiada: cantidadInput,
        nuevo_stock: cantidadInput,
        categoria: nuevaCategoria, // <--- ESTO FALTABA (VITAL PARA EL PDF) [cite: 2026-03-12]
        precio_en_momento: precioNumerico
      }]);
      toast.success(`${nombreNormalizado} añadido a bodega`);
    }
  }

  // Limpieza y refresco total [cite: 2026-03-12]
  setNuevoNombre('');
  setNuevoPrecio('0');
  setNuevaCantidad(1);
  await fetchStock(); // Forzamos la recarga de las tarjetas [cite: 2026-03-12]
  
};

const bulkUpdate = async (ing: Ingrediente) => {
  const { value: cantidad } = await Swal.fire({
    title: `SUMINISTRO: ${ing.nombre}`,
    input: 'number',
    inputLabel: '¿Cuánta cantidad entra en bodega?',
    inputPlaceholder: 'Ej: 20',
    background: '#25282C',
    color: '#fff',
    confirmButtonColor: '#25D366',
    showCancelButton: true
  });

  if (cantidad && parseInt(cantidad) > 0) {
    const nCantidad = parseInt(cantidad);
    const nuevoStock = ing.stock_actual + nCantidad;

    const { error } = await supabase.from('ingredientes').update({ stock_actual: nuevoStock }).eq('id', ing.id);

    if (!error) {
      await supabase.from('historial').insert([{
        ingrediente_id: ing.id,
        nombre_ingrediente: ing.nombre,
        tipo_movimiento: 'incremento',
        cantidad_cambiada: nCantidad, // REGISTRA EL 20 DE GOLPE
        nuevo_stock: nuevoStock,
        categoria: ing.categoria,
        precio_en_momento: ing.precio_unitario
      }]);
      
      fetchStock();
      toast.success(`Entrada de ${nCantidad} unidades registrada.`);
    }
  }
};

  const updateStock = async (ing: Ingrediente, delta: number) => {
  const newStock = Math.max(0, ing.stock_actual + delta);
  if (newStock === ing.stock_actual) return;

  setIngredientes(prev => prev.map(i => i.id === ing.id ? { ...i, stock_actual: newStock } : i));

  const { error: errorStock } = await supabase
    .from('ingredientes')
    .update({ stock_actual: newStock })
    .eq('id', ing.id);

  if (!errorStock) {
    // Registramos en historial CON EL PRECIO ACTUAL
    await supabase.from('historial').insert([{
      ingrediente_id: ing.id,
      nombre_ingrediente: ing.nombre,
      tipo_movimiento: delta > 0 ? 'incremento' : 'decremento',
      cantidad_cambiada: Math.abs(delta),
      nuevo_stock: newStock,
      precio_en_momento: ing.precio_unitario, // <--- ESTO CORRIGE EL NULL
      categoria: ing.categoria, // <--- FUNDAMENTAL PARA EL PDF
    }]);
    
    
  }
};

  // 1. FUNCIÓN PARA ELIMINAR
const deleteIngrediente = async (id: string, nombre: string) => {
  const res = await Swal.fire({
    title: '¿ELIMINAR INGREDIENTE?',
    text: `Vas a borrar ${nombre.toUpperCase()} de la bodega. Esta acción es irreversible.`,
    icon: 'warning',
    showCancelButton: true,
    confirmButtonColor: '#ef4444',
    cancelButtonColor: '#444444',
    confirmButtonText: 'SÍ, ELIMINAR',
    background: '#25282C',
    color: '#fff'
  });

  if (res.isConfirmed) {
    const { error } = await supabase.from('ingredientes').delete().eq('id', id);
    if (!error) {
      fetchStock();
      toast.success('Ingrediente eliminado');
    }
  }
};

    const editIngrediente = async (ing: Ingrediente) => {
        const { value: formValues } = await Swal.fire({
        title: 'EDITAR INGREDIENTE',
        background: '#25282C',
        color: '#fff',
        html: `
        <div style="display: flex; flex-direction: column; gap: 15px; padding: 10px;">
            <input id="swal-nombre" class="swal2-input" style="margin:0; width: 100%; color: white;" value="${ing.nombre}" placeholder="Nombre">
            <input id="swal-precio" type="number" class="swal2-input" style="margin:0; width: 100%; color: white;" value="${ing.precio_unitario}" placeholder="Precio ₡">
            <select id="swal-categoria" class="swal2-input" style="margin:0; width: 100%; color: white;">
            ${CATEGORIAS.map(cat => `<option value="${cat}" ${cat === ing.categoria ? 'selected' : ''}>${cat}</option>`).join('')}
            </select>
        </div>
        `,
        focusConfirm: false,
        confirmButtonColor: '#D4AF37',
        preConfirm: () => {
        return {
            nombre: (document.getElementById('swal-nombre') as HTMLInputElement).value,
            precio_unitario: parseFloat((document.getElementById('swal-precio') as HTMLInputElement).value),
            categoria: (document.getElementById('swal-categoria') as HTMLSelectElement).value
        }
        }
    });

        if (formValues) {
            const precioAnterior = ing.precio_unitario;
            const precioNuevo = formValues.precio_unitario;

            // 1. Actualizamos el ingrediente en Supabase
            const { error: errorUpdate } = await supabase
            .from('ingredientes')
            .update(formValues)
            .eq('id', ing.id);

            if (!errorUpdate) {
            // 2. Si el precio cambió, dejamos huella en la bitácora
            if (precioAnterior !== precioNuevo) {
                await supabase.from('historial').insert([{
                ingrediente_id: ing.id,
                nombre_ingrediente: formValues.nombre,
                tipo_movimiento: 'ajuste_precio', // Tipo especial para el reporte
                cantidad_cambiada: 0, // No varía el stock
                nuevo_stock: ing.stock_actual,
                categoria: formValues.categoria,
                precio_en_momento: precioNuevo
                }]);
            }

            fetchStock();
            toast.success('Cambios y bitácora actualizados');
            }
        }
    };

  const generarPedido = () => {
    const paraPedir = ingredientes.filter(ing => ing.stock_actual <= 1);
    if (paraPedir.length === 0) return toast.info('Stock completo');
    let msg = `*PEDIDO CHEFSTACK*%0A`;
    paraPedir.forEach(i => msg += `%0A• ${i.nombre.toUpperCase()} (${i.stock_actual === 0 ? 'AGOTADO' : 'BAJO'})`);
    window.open(`https://wa.me/?text=${msg}`, '_blank');
  };

  

  const datosGrafico = useMemo(() => {
  // 1. Filtramos las categorías que tienen inventario real
  return CATEGORIAS
    .filter(cat => ingredientes.some(i => i.categoria === cat))
    .map(cat => {
      // 2. Calculamos el valor total por cada categoría
      const valorTotal = ingredientes
        .filter(i => i.categoria === cat)
        .reduce((acc, i) => acc + (i.stock_actual * (i.precio_unitario || 0)), 0);

      // 3. Devolvemos un objeto nítido por categoría (esto es lo que recorre .map)
      return {
        name: cat,
        value: valorTotal,
        color: getColor(cat),
        emoji: getEmoji(cat)
      };
    });
}, [ingredientes]);
    


  const verHistorialCompleto = async () => {
  const { data } = await supabase.from('historial').select('*').order('fecha', { ascending: false }).limit(100);
  const esDiaUno = new Date().getDate() === 1;

  // Generamos las filas de la bitácora
  const filasHtml = data?.map(m => `
    <div style="display: grid; grid-template-columns: 1fr 2fr 1fr; gap: 10px; border-bottom: 1px solid rgba(255,255,255,0.05); padding: 12px 0; align-items: center; text-align: left;">
      <div style="font-size: 9px; font-family: monospace; color: #8E8E8A;">
        ${new Date(m.fecha).toLocaleDateString()}<br>${new Date(m.fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
      </div>
      <div>
        <div style="font-size: 13px; font-weight: bold; color: white;">${m.nombre_ingrediente.toUpperCase()}</div>
        <div style="font-size: 9px; color: ${m.tipo_movimiento === 'incremento' ? '#10b981' : '#ef4444'}; font-weight: 800;">
          ${m.tipo_movimiento === 'incremento' ? '▲ ENTRADA' : '▼ SALIDA'}
        </div>
      </div>
      <div style="text-align: right;">
        <div style="font-size: 14px; font-family: monospace; font-weight: bold; color: #D4AF37;">
          ${m.tipo_movimiento === 'incremento' ? '+' : '-'}${m.cantidad_cambiada}
        </div>
        <div style="font-size: 9px; color: #8E8E8A;">Stock: ${m.nuevo_stock}</div>
      </div>
    </div>
  `).join('') || '<p style="padding: 20px; color: #888;">Sin movimientos.</p>';

  Swal.fire({
    title: 'AUDITORÍA DE MOVIMIENTOS',
    html: `
      <div style="max-height: 350px; overflow-y: auto; margin: 20px 0; padding-right: 10px; border-top: 1px solid rgba(255,255,255,0.1);">
        ${filasHtml}
      </div>
      
      <div style="display: flex; flex-direction: column; gap: 10px; margin-top: 15px;">
        <button id="btn-pdf-seguro" class="swal2-confirm swal2-styled" style="background-color: #25D366; border-radius: 15px; width: 100%; margin: 0; font-weight: 800;">
          📥 GENERAR RESPALDO PDF
        </button>

        ${(esDiaUno || haDescargadoPDF) ? `
          <button id="btn-reset-seguro" class="swal2-deny swal2-styled" style="background-color: #ef4444; border-radius: 15px; font-size: 11px; width: 100%; margin: 0; font-weight: 800;">
            ⚠️ REINICIAR BITÁCORA (CIERRE DE CICLO)
          </button>
        ` : `
          <div style="background: rgba(0,0,0,0.2); padding: 10px; border-radius: 15px;">
            <p style="font-size: 10px; color: #D4AF37; font-weight: bold; margin: 0;">
              🔒 BORRADO BLOQUEADO
            </p>
            <p style="font-size: 9px; color: #888; margin-top: 4px;">
              Solo disponible al descargar el PDF o cada día 1 de mes.
            </p>
          </div>
        `}
      </div>
    `,
    showConfirmButton: false,
    background: '#25282C',
    color: '#fff',
    didOpen: () => {
      document.getElementById('btn-pdf-seguro')?.addEventListener('click', () => {
        exportarHistorialPDF(); // Esta función debe poner setHaDescargadoPDF(true)
        Swal.close();
      });
      
      document.getElementById('btn-reset-seguro')?.addEventListener('click', () => {
        vaciarBitacora(); // Esta función pide la confirmación final
        Swal.close();
      });
    }
  });
};


const exportarHistorialPDF = async () => {
  const { data, error } = await supabase.from('historial').select('*').order('fecha', { ascending: false });
  if (error || !data) return toast.error('Error al obtener datos');

  const doc = new jsPDF('l', 'mm', 'a4');
  const ahora = new Date();
  const fechaDescarga = ahora.toLocaleDateString();
  const horaDescarga = ahora.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

  // 1. Cabecera [cite: 2026-03-12]
  doc.setFontSize(22);
  doc.setTextColor(212, 175, 55); 
  doc.text('CHEFSTACK - AUDITORÍA FINANCIERA', 14, 20);

  doc.setFontSize(10);
  doc.setTextColor(100);
  doc.text(`Reporte generado por Chef: Domingo C. García`, 14, 28);
  doc.setFontSize(9);
  doc.text(`Descargado el: ${fechaDescarga} a las ${horaDescarga}`, 14, 34);

  // 2. Tablas de movimientos [cite: 2026-03-12]
  const formatoFila = (m: Movimiento) => {
    const precio = m.precio_en_momento || 0;
    const totalMovimiento = m.cantidad_cambiada * precio;
    const unidad = getUnidad(m.categoria || 'Abarrotes');
    
    return [
      new Date(m.fecha).toLocaleDateString(),
      new Date(m.fecha).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      m.nombre_ingrediente.toUpperCase(),
      m.tipo_movimiento === 'incremento' ? `+${m.cantidad_cambiada} ${unidad}` : `-${m.cantidad_cambiada} ${unidad}`,
      `CRC ${totalMovimiento.toLocaleString()}`,
      `${m.nuevo_stock} ${unidad}`
    ];
  };

  const entradas = data.filter(m => m.tipo_movimiento === 'incremento').map(formatoFila);
  const salidas = data.filter(m => m.tipo_movimiento === 'decremento').map(formatoFila);

  const encabezado = [['Fecha', 'Hora', 'Item', 'Cant.', 'Valor (CRC)', 'Saldo']];

  autoTable(doc, {
    startY: 45,
    head: encabezado,
    body: entradas,
    headStyles: { fillColor: [16, 185, 129] },
    margin: { right: 150 },
    theme: 'grid',
    styles: { fontSize: 7, font: "helvetica" }
  });

  autoTable(doc, {
    startY: 45,
    head: encabezado,
    body: salidas,
    headStyles: { fillColor: [239, 68, 68] },
    margin: { left: 150 },
    theme: 'grid',
    styles: { fontSize: 7, font: "helvetica" }
  });

  // 3. SECCIÓN: GRÁFICO DE BARRAS (En página nueva) [cite: 2026-03-12]
  doc.addPage(); 
  doc.setFontSize(16);
  doc.setTextColor(212, 175, 55); 
  doc.text('ANÁLISIS DE INVERSIÓN POR CATEGORÍA', 14, 20);

  doc.setFontSize(9);
  doc.setTextColor(100);
  doc.text('Distribución del capital activo en bodega al momento del cierre.', 14, 26);

  const totalesPorCat = CATEGORIAS.map(cat => {
    const suma = ingredientes
      .filter(i => i.categoria === cat)
      .reduce((acc, i) => acc + (i.stock_actual * (i.precio_unitario || 0)), 0);
    return { cat, suma, color: getColor(cat) };
  }).filter(c => c.suma > 0);

  if (totalesPorCat.length > 0) {
    const maxValor = Math.max(...totalesPorCat.map(t => t.suma));
    const chartWidth = 180;
    const chartStartX = 45;
    let currentY = 45;

    totalesPorCat.forEach((data) => {
      doc.setFontSize(8);
      doc.setTextColor(50);
      doc.text(data.cat.toUpperCase(), 14, currentY + 4);

      const barWidth = (data.suma / maxValor) * chartWidth;
      const r = parseInt(data.color.slice(1, 3), 16);
      const g = parseInt(data.color.slice(3, 5), 16);
      const b = parseInt(data.color.slice(5, 7), 16);

      doc.setFillColor(r, g, b);
      doc.rect(chartStartX, currentY, barWidth, 6, 'F');

      doc.setTextColor(r, g, b);
      doc.setFontSize(7);
      doc.text(`CRC ${data.suma.toLocaleString()}`, chartStartX + barWidth + 2, currentY + 4);
      currentY += 12; 
    });

    doc.setFontSize(8);
    doc.setTextColor(150);
    doc.text(`Total Auditoría: CRC ${capitalReal.toLocaleString()}`, 14, currentY + 10);
  }

  // 4. GUARDAR (Último paso siempre) [cite: 2026-03-12]
  const nombreArchivo = `ChefStack_Auditoria_${fechaDescarga.replace(/\//g, '-')}.pdf`;
  doc.save(nombreArchivo);
  setHaDescargadoPDF(true); 
};


    const vaciarBitacora = async () => {
    const confirmacion = await Swal.fire({
        title: '¿REINICIAR BITÁCORA?',
        text: "Esta acción borrará todos los movimientos. Asegúrate de haber descargado el PDF.",
        icon: 'warning',
        showCancelButton: true,
        confirmButtonColor: '#ef4444',
        cancelButtonColor: '#444444',
        confirmButtonText: 'SÍ, BORRAR TODO',
        cancelButtonText: 'CANCELAR',
        background: '#25282C',
        color: '#fff'
    });

    if (confirmacion.isConfirmed) {
        const { error } = await supabase.from('historial').delete().neq('id', '00000000-0000-0000-0000-000000000000'); // Borra todo
        
        if (!error) {
        toast.success('Bitácora reiniciada', { description: 'Lista para el nuevo mes.' });
        } else {
        toast.error('Error al vaciar');
        }
    }
    };


    useEffect(() => {
    const verificarDiaUno = () => {
        const hoy = new Date();
        if (hoy.getDate() === 1) {
        Swal.fire({
            title: '🔔 CIERRE DE MES',
            text: 'Es 1° de mes. Por seguridad, te recomendamos generar el PDF de auditoría mensual ahora mismo.',
            icon: 'info',
            confirmButtonColor: '#D4AF37',
            confirmButtonText: 'ENTENDIDO',
            background: '#444444',
            color: '#fff'
        });
        }
    };
    verificarDiaUno();
    }, []);


    // Ordenamos los ingredientes filtrados según el orden oficial de CATEGORIAS
    // const ingredientesOrdenados = [...filtrados].sort((a, b) => {
    // const indiceA = CATEGORIAS.indexOf(a.categoria);
    // const indiceB = CATEGORIAS.indexOf(b.categoria);
    // return indiceA - indiceB;
    // });


 


  return (
    <div className="min-h-screen bg-chef-dark text-white font-sans selection:bg-chef-gold pb-20">
      
      {/* HEADER STICKY */}
      <header className="sticky top-0 z-50 bg-chef-dark/90 backdrop-blur-md border-b border-white/10 px-6 py-4">
        <div className="max-w-7xl mx-auto flex justify-between items-center">
            <div className="flex gap-4 md:gap-10">
                <div className="flex flex-col">
                    <span className="text-[8px] font-black uppercase tracking-widest text-chef-gold">Capital Bodega</span>
                    <span className="text-xl font-mono font-bold">₡{capitalReal.toLocaleString()}</span>
                </div>
                <button 
                onClick={verHistorialCompleto} // Llama directamente al modal
                className="flex flex-col border-l border-white/10 pl-6 cursor-pointer hover:opacity-70 transition-all"
                >
                    <span className="text-[8px] font-black uppercase tracking-widest text-chef-gold">
                    Historial
                    </span>
                    <span className="text-xl font-mono font-bold">
                    AUDITAR •
                    </span>
                </button>
                <div className="flex flex-col border-l border-white/10 pl-6">
                    <span className="text-[8px] font-black uppercase tracking-widest text-chef-gold">Alertas</span>
                    <span className="text-xl font-mono font-bold">{ingredientes.filter(i => i.stock_actual <= 1).length}</span>
                </div>
                <button onClick={generarPedido} className="bg-[#25D366] p-3 rounded-xl ml-2 active:scale-90 transition-all">
                  <svg width="20" height="20" fill="currentColor" viewBox="0 0 24 24"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413z"/></svg>
                </button>
            </div>
            <div className="text-right hidden sm:block">
                <p className="text-[8px] font-black text-chef-gold uppercase">Executive Chef</p>
                <p className="text-sm font-serif italic">Domingo C. García</p>
            </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-6 py-12">
        <h1 className="text-7xl md:text-9xl font-serif italic tracking-tighter mb-12">Chef<span className="text-chef-gold">Stack</span></h1>

        {/* DASHBOARD SIMPLIFICADO Y NÍTIDO */}
        <section className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-16">
        {/* Gráfico de Inversión */}
        <div className="bg-chef-card p-8 rounded-[3rem] flex items-center gap-10 border border-white/5 shadow-2xl overflow-hidden">
            {/* CONTENEDOR DEL GRÁFICO - Limpio y centrado [cite: 2026-03-12] */}
            <div className="w-40 h-40 relative flex items-center justify-center">
                <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                    <Pie
                    data={datosGrafico}
                    innerRadius={65} // Un poco más fino para que sea más elegante [cite: 2026-03-12]
                    outerRadius={80}
                    paddingAngle={8}  // Más espacio entre segmentos [cite: 2026-03-12]
                    dataKey="value"
                    stroke="none"      // Eliminamos bordes extraños [cite: 2026-03-12]
                    >
                    {datosGrafico.map((entry, index) => (
                        <Cell 
                        key={`cell-${index}`} 
                        fill={entry.color} 
                        className="hover:opacity-80 transition-opacity outline-none" 
                        />
                    ))}
                    </Pie>
                </PieChart>
                </ResponsiveContainer>
                
                {/* VALOR CENTRAL: Capital total en el centro del donut [cite: 2026-03-12] */}
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                <span className="text-[8px] font-black text-chef-gold uppercase tracking-tighter opacity-50">Total</span>
                <span className="text-xs font-mono font-bold">₡{(capitalReal / 1000).toFixed(1)}k</span>
                </div>
            </div>

            {/* LEYENDA DETALLADA [cite: 2026-03-12] */}
            <div className="flex-1">
                <h4 className="text-[10px] font-black uppercase tracking-[0.3em] text-chef-gold mb-6 flex items-center gap-2">
                <span className="w-1.5 h-1.5 rounded-full bg-chef-gold animate-pulse"></span>
                Inversión Activa
                </h4>
                <div className="grid grid-cols-1 gap-3">
                {datosGrafico.map(d => ( // Quitamos el .slice para ver todo el inventario [cite: 2026-03-12]
                    <div key={d.name} className="flex justify-between items-center group">
                    <div className="flex items-center gap-2">
                        <span className="text-sm">{d.emoji}</span>
                        <span className="text-[10px] text-chef-muted font-bold uppercase tracking-widest group-hover:text-white transition-colors">
                        {d.name}
                        </span>
                    </div>
                    <div className="flex items-center gap-3">
                        <div className="h-[1px] w-8 bg-white/5 group-hover:bg-white/20 transition-all"></div>
                        <span className="text-xs font-mono font-bold text-white/90">
                        ₡{d.value.toLocaleString()}
                        </span>
                    </div>
                    </div>
                ))}
                </div>
            </div>
        </div>

        {/* Buscador Destacado */}
        <div className="bg-chef-gold p-10 rounded-[3rem] text-black shadow-2xl flex flex-col justify-center">
            <p className="text-[11px] font-black uppercase opacity-60 mb-2 tracking-widest">Buscador de Bodega</p>
            <input 
            type="text" 
            placeholder="Filtrar ingredientes..." 
            value={busqueda} 
            onChange={e => setBusqueda(e.target.value)} 
            className="w-full bg-transparent border-b-2 border-black/20 py-4 outline-none font-serif italic text-4xl placeholder:text-black/10 transition-all focus:border-black" 
            />
        </div>
        </section>  

        {/* FORMULARIO */}
        <form onSubmit={handleAdd} className="bg-chef-card p-8 rounded-[3rem] border border-white/10 mb-12 flex flex-col gap-6 shadow-2xl">
            <input 
                type="text" 
                value={nuevoNombre} 
                onChange={e => setNuevoNombre(e.target.value)} 
                placeholder="¿Qué entra en cocina? (Ej: PATATAS)" 
                className="bg-transparent border-b border-white/5 py-4 text-4xl font-light outline-none focus:border-chef-gold transition-all" 
            />
            
            <div className="grid grid-cols-2 md:grid-cols-5 gap-4 items-end">
                {/* CAMPO: PRECIO */}
                <div className="flex flex-col">
                <label className="text-[9px] font-black text-chef-gold uppercase mb-2 tracking-widest">Precio ₡</label>
                <input type="number" value={nuevoPrecio} onChange={e => setNuevoPrecio(e.target.value)} className="bg-white/5 border border-white/10 rounded-2xl py-4 text-center font-mono text-xl focus:border-chef-gold outline-none" />
                </div>

                {/* NUEVO CAMPO: CANTIDAD (Sacos/Kilos/Unidades) */}
                <div className="flex flex-col">
                <label className="text-[9px] font-black text-emerald-400 uppercase mb-2 tracking-widest">Cantidad</label>
                <input 
                    type="number" 
                    value={nuevaCantidad} 
                    onChange={e => setNuevaCantidad(parseInt(e.target.value) || 1)} 
                    className="bg-emerald-400/5 border border-emerald-400/20 rounded-2xl py-4 text-center font-mono text-xl text-emerald-400 focus:border-emerald-400 outline-none" 
                />
                </div>

                {/* CAMPO: CATEGORÍA */}
                <div className="flex flex-col col-span-2 md:col-span-1">
                <label className="text-[9px] font-black text-chef-gold uppercase mb-2 tracking-widest">Categoría</label>
                <select value={nuevaCategoria} onChange={e => setNuevaCategoria(e.target.value)} className="bg-white/5 border border-white/10 rounded-2xl py-4 px-4 uppercase text-[10px] font-black text-chef-gold outline-none">
                    {CATEGORIAS.map(c => <option key={c} value={c} className="bg-chef-card">{c}</option>)}
                </select>
                </div>

                {/* BOTÓN AÑADIR */}
                <button className="col-span-2 bg-chef-gold text-black font-black h-16 rounded-2xl active:scale-95 transition-all shadow-lg hover:bg-white transition-colors cursor-pointer">
                REGISTRAR ENTRADA
                </button>
            </div>
            </form>

        {/* GRID INGREDIENTES */}
        <div className="space-y-8 mb-20">
        {CATEGORIAS.map(cat => {
            const items = filtrados.filter(i => i.categoria?.toLowerCase() === cat.toLowerCase());
            if (items.length === 0) return null;

            const totalCategoria = items.reduce((acc, ing) => acc + (ing.stock_actual * (ing.precio_unitario || 0)), 0);
            const estaColapsada = categoriasColapsadas.includes(cat);
            const colorTema = getColor(cat); // Obtenemos el color nítido de la categoría [cite: 2026-03-12]

            return (
            <section key={cat} className="animate-fadeIn">
                {/* CABECERA DINÁMICA CON COLOR TEMÁTICO */}
                <div 
                onClick={() => toggleCategoria(cat)}
                className="flex items-center gap-4 mb-4 cursor-pointer group select-none hover:bg-white/5 p-2 rounded-3xl transition-all"
                >
                {/* Icono con fondo y borde dinámico [cite: 2026-03-12] */}
                <div 
                    className={`w-12 h-12 rounded-2xl flex items-center justify-center text-2xl shadow-lg border transition-all ${estaColapsada ? 'opacity-40 grayscale' : 'opacity-100'}`}
                    style={{ 
                    borderColor: estaColapsada ? '#ffffff10' : `${colorTema}44`, 
                    backgroundColor: estaColapsada ? '#ffffff05' : `${colorTema}15`,
                    color: colorTema 
                    }}
                >
                    {getEmoji(cat)}
                </div>
                
                <div className="flex flex-col flex-1">
                    <div className="flex items-center gap-3">
                    <h2 
                        className="font-black uppercase tracking-[0.2em] text-[11px] transition-colors"
                        style={{ color: estaColapsada ? '#ffffff40' : colorTema }}
                    >
                        {cat}
                    </h2>
                    <svg 
                        className={`w-3 h-3 transition-transform duration-300 ${estaColapsada ? '-rotate-90 text-white/20' : 'rotate-0'}`} 
                        style={{ color: estaColapsada ? 'currentColor' : colorTema }}
                        fill="none" stroke="currentColor" viewBox="0 0 24 24"
                    >
                        <path d="M19 9l-7 7-7-7" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"/>
                    </svg>
                    </div>
                    
                    <div className="flex items-center gap-4 mt-1">
                    <span className="text-[9px] text-white/30 font-mono">
                        {items.length} {items.length === 1 ? 'ITEM' : 'ITEMS'}
                    </span>
                    <span className="w-1 h-1 bg-white/10 rounded-full"></span>
                    <span className="text-[10px] font-mono font-bold text-emerald-400">
                        ₡{totalCategoria.toLocaleString()}
                    </span>
                    </div>
                </div>
                
                <div 
                    className="h-[1px] flex-[2] ml-4 opacity-20 transition-all"
                    style={{ background: `linear-gradient(to right, ${colorTema}, transparent)` }}
                ></div>
                </div>

                {/* GRID DE PRODUCTOS */}
                {!estaColapsada && (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-slideDown">
                    {items.map(ing => (
                    <div 
                        key={ing.id} 
                        className="bg-chef-card p-6 rounded-[2.5rem] border-l-4 transition-all hover:shadow-2xl hover:-translate-y-1"
                        style={{ borderLeftColor: ing.stock_actual <= 1 ? '#ef4444' : colorTema }} // Rojo si hay poco stock, color categoría si está OK [cite: 2026-03-12]
                    >
                        {/* HEADER DE LA CARD CON ACCIONES */}
                        <div className="flex justify-between items-start mb-4">
                        <span className="text-[9px] font-black uppercase opacity-30 tracking-widest">
                            ID: {ing.id.slice(0, 5)}
                        </span>
                        <div className="flex gap-3 text-white/40">
                            <button onClick={() => editIngrediente(ing)} className="hover:text-chef-gold transition-colors"><svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M11 5H6a2 2 0 00-2 2v11a2 2 0 002 2h11a2 2 0 002-2v-5m-1.414-9.414a2 2 0 112.828 2.828L11.828 15H9v-2.828l8.586-8.586z" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
                            <button onClick={() => deleteIngrediente(ing.id, ing.nombre)} className="hover:text-red-500 transition-colors"><svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg></button>
                        </div>
                        </div>

                        <div className="flex items-center gap-4 mb-8 text-3xl font-bold">
                        <h3 className="truncate uppercase tracking-tighter">{ing.nombre}</h3>
                        </div>

                        {/* VALORES Y STOCK */}
                        <div className="flex items-center justify-between bg-black/30 rounded-3xl p-4 border border-white/5">
                        <div className="flex flex-col">
                            <span className="text-[8px] font-black opacity-60 uppercase mb-1" style={{ color: colorTema }}>VALOR TOTAL</span>
                            <p className="font-mono text-sm font-bold">
                            ₡{(ing.stock_actual * (ing.precio_unitario || 0)).toLocaleString()}
                            </p>
                        </div>
                        
                        <div className="flex items-center gap-3 bg-chef-dark/50 p-2 rounded-2xl border border-white/5">
                            <button onClick={() => updateStock(ing, -1)} className="w-8 h-8 flex items-center justify-center text-chef-gold text-xl font-black hover:bg-white/5 rounded-full transition-all">−</button>
                            <div className="flex flex-col items-center min-w-[40px]">
                            <span className="text-lg font-mono font-bold">{ing.stock_actual}</span>
                            <span className="text-[7px] font-black uppercase -mt-1" style={{ color: colorTema }}>
                                {getUnidad(ing.categoria)}
                            </span>
                            </div>
                            <button onClick={() => updateStock(ing, 1)} className="w-8 h-8 flex items-center justify-center text-chef-gold text-xl font-black hover:bg-white/5 rounded-full transition-all">+</button>
                            
                            <button 
                            onClick={() => bulkUpdate(ing)} 
                            className="w-10 h-10 flex items-center justify-center text-emerald-500 hover:text-emerald-400 transition-all active:scale-90"
                            >
                            <svg width="28" height="28" viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <circle cx="12" cy="12" r="10" fill="currentColor" className="opacity-10" />
                                <path d="M12 16V8M12 8L8 12M12 8L16 12" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                            </button>
                        </div>
                        </div>
                    </div>
                    ))}
                </div>
                )}
            </section>
            );
        })}
        </div>
      </main>
    </div>
  );
}