// Carteira FICTÍCIA, com bancos inventados. Os dias exatos de vencimento do Tesouro também são inventados.
// Nunca coloque aqui um título de verdade: este arquivo é público.
export const CARTEIRA_FICTICIA = [
  { id: 'f1', nome: 'CDB prefixado', tipo: 'CDB', instituicao: 'Banco Alfa', aplicado: 10000, inicio: '2025-01-02', vencimento: '2027-01-04', indexador: 'pre', taxa: 0.12, liquidez: false },
  { id: 'f2', nome: 'CDB 100% CDI', tipo: 'CDB', instituicao: 'Banco Beta', aplicado: 240000, inicio: '2026-03-10', vencimento: '2029-03-12', indexador: 'cdi', taxa: 1, liquidez: true },
  { id: 'f3', nome: 'LCI 92% CDI', tipo: 'LCI', instituicao: 'Banco Beta', aplicado: 30000, inicio: '2026-06-15', vencimento: '2028-06-15', indexador: 'cdi', taxa: 0.92, liquidez: false },
  { id: 'f4', nome: 'LCA prefixada', tipo: 'LCA', instituicao: 'Banco Gama', aplicado: 8000, inicio: '2026-02-03', vencimento: '2028-02-03', indexador: 'pre', taxa: 0.11, liquidez: false },
  { id: 'f5', nome: 'Tesouro Selic', tipo: 'Tesouro Selic', instituicao: 'Tesouro', aplicado: 16000, quantidade: 0.85, inicio: '2026-05-05', vencimento: '2031-03-01', indexador: 'selic', taxa: 1, liquidez: true },
  { id: 'f6', nome: 'Tesouro IPCA+ 7%', tipo: 'Tesouro IPCA+', instituicao: 'Tesouro', aplicado: 12000, quantidade: 5.26, inicio: '2025-08-20', vencimento: '2035-05-15', indexador: 'ipca', taxa: 0.07, liquidez: true },
];
