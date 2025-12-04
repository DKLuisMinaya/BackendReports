import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { pool } from "./db.js";
import cors from "cors";

dotenv.config();



const app = express();
app.use(express.json());


app.use(cors({
  origin: '*',
  methods: ['GET','POST','PUT','DELETE'],
  allowedHeaders: ['Content-Type', 'Authorization']
}));




const TOKEN_KEY = process.env.TOKEN_KEY;


app.get('/', (req, res) => {
  res.status(200).send('Servidor activo y funcionando.');
});


app.post("/login", async (req, res) => {
  try {
    const { username, password } = req.body;

    if (!(username && password)) {
      return res.status(400).json({ message: "Todos los campos son requeridos" });
    }

    const [rows] = await pool.query("SELECT * FROM usuarios WHERE username = ?", [username]);
    if (rows.length === 0) {
      return res.status(401).json({ message: "Usuario no encontrado" });
    }

    const user = rows[0];

    const isPasswordValid = await bcrypt.compare(password, user.password);
    if (!isPasswordValid) {
      return res.status(401).json({ message: "Password incorrecto" });
    }

    const token = jwt.sign(
      { id: user.id, username: user.username, rol: user.id_rol },
      TOKEN_KEY,
      { expiresIn: "1h" }
    );

    res.status(200).json({
      message: "Login exitoso",
      token,
      dataUser: {
        id: user.id_usuario,
        user: user.username,
        rol: user.id_rol,
        nombre: user.nombre,
        telefono: user.telefono,
        cedula: user.cedula
  }
    });
  } catch (err) {
    console.error("Error login:", err.message);
    res.status(500).json({ error: "Error en el servidor" });
  }
});

app.post("/register", async (req, res) => {
  try {
    const { username, password, nombre, cedula, telefono, id_rol } = req.body;

    if (!(username && password && nombre && cedula && id_rol)) {
      return res.status(400).json({ message: "Todos los campos requeridos" });
    }


    const hashedPassword = await bcrypt.hash(password, 10);

   
    const [result] = await pool.query(
      `INSERT INTO Usuarios (username, password, nombre, cedula, telefono, id_rol)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [username, hashedPassword, nombre, cedula, telefono || null, id_rol]
    );

    res.status(201).json({ message: "Usuario registrado", id: result.insertId });

  } catch (error) {
    console.error("Error al registrar usuario:", error.message);
    res.status(500).json({ error: "Error en el servidor" });
  }
});  

app.get("/perfil", (req, res) => {
  try {
    const token = req.headers["authorization"]?.split(" ")[1]; // "Bearer token"
    if (!token) {
      return res.status(403).json({ message: "Token requerido" });
    }

    const decoded = jwt.verify(token, TOKEN_KEY);
    res.json({ message: "Acceso permitido", user: decoded });
  } catch (err) {
    res.status(401).json({ message: "Token inválido o expirado" });
  }
});


app.get("/vehiculos/:cooperativaId", async (req, res) => {
  const { cooperativaId } = req.params;
  try {
    const [vehiculos] = await pool.query(
      `SELECT id_vehiculo, matricula, modelo, nombre
       FROM vehiculo 
       WHERE id_cooperativa = ?`,//rebrand de tabla
      [cooperativaId]
    );
    res.json(vehiculos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al listar vehículos" });
  }
});


app.get('/reportes/:vehiculoId/:fecha', async (req, res) => {
  const { vehiculoId, fecha } = req.params;

  const conn = await pool.getConnection();
  try {
    const [reportes] = await conn.query(
      `SELECT 
          r.id_rubro,
          r.id_turno,
          r.fecha,
          r.anticipotBoleteria,
          r.creditoCombustible,
          r.observaciones,
          t.hora_salida,
          t.hora_llegada,

          (SELECT c.nombre 
             FROM asignaciones a
             JOIN choferes c ON c.id = a.id_chofer
            WHERE a.id_turno = r.id_turno 
              AND a.id_vehiculo = ?
            LIMIT 1) AS chofer,

          (SELECT o.nombre 
             FROM asignaciones a
             JOIN oficiales o ON o.id = a.id_oficial
            WHERE a.id_turno = r.id_turno 
              AND a.id_vehiculo = ?
            LIMIT 1) AS oficial,

          i.vuelta_1, i.vuelta_2, i.vuelta_3, i.vuelta_4, i.sanMateo,

          g.sello, g.despachador, g.hoja, g.agua, g.almuerzo, g.guardia,
          g.sello_portoviejo, g.fenacotip, g.diesel_1, g.diesel_2, g.diesel_3, 
          g.chofer AS gasto_chofer, g.otros,

          -- Totales calculados
          (COALESCE(i.vuelta_1,0) + COALESCE(i.vuelta_2,0) + COALESCE(i.vuelta_3,0) + 
           COALESCE(i.vuelta_4,0) + COALESCE(i.sanMateo,0)) AS total_ingresos,

          (COALESCE(g.sello,0) + COALESCE(g.despachador,0) + COALESCE(g.hoja,0) + 
           COALESCE(g.agua,0) + COALESCE(g.almuerzo,0) + COALESCE(g.guardia,0) + 
           COALESCE(g.sello_portoviejo,0) + COALESCE(g.fenacotip,0) + 
           COALESCE(g.diesel_1,0) + COALESCE(g.diesel_2,0) + COALESCE(g.diesel_3,0) + 
           COALESCE(g.chofer,0) + COALESCE(g.otros,0)) AS total_gastos,

          -- Nuevo campo: balance
          ((COALESCE(i.vuelta_1,0) + COALESCE(i.vuelta_2,0) + COALESCE(i.vuelta_3,0) + 
            COALESCE(i.vuelta_4,0) + COALESCE(i.sanMateo,0))
           -
           (COALESCE(g.sello,0) + COALESCE(g.despachador,0) + COALESCE(g.hoja,0) + 
            COALESCE(g.agua,0) + COALESCE(g.almuerzo,0) + COALESCE(g.guardia,0) + 
            COALESCE(g.sello_portoviejo,0) + COALESCE(g.fenacotip,0) + 
            COALESCE(g.diesel_1,0) + COALESCE(g.diesel_2,0) + COALESCE(g.diesel_3,0) + 
            COALESCE(g.chofer,0) + COALESCE(g.otros,0))) AS balance

      FROM rubro r
      LEFT JOIN turno t ON t.id_turno = r.id_turno
      LEFT JOIN ingresos i ON i.id_rubro = r.id_rubro
      LEFT JOIN gastos g ON g.id_rubro = r.id_rubro
      WHERE r.fecha = ? 
        AND EXISTS (
          SELECT 1 FROM asignaciones a 
          WHERE a.id_turno = r.id_turno 
            AND a.id_vehiculo = ?
        )`,
      [vehiculoId, vehiculoId, fecha, vehiculoId]
    );

    const reportesFormateados = reportes.map(r => ({
      id_rubro: r.id_rubro,
      fecha: r.fecha,
      turno: { 
        id_turno: r.id_turno,
        hora_salida: r.hora_salida, 
        hora_llegada: r.hora_llegada 
      },
      chofer: r.chofer,
      oficial: r.oficial,
      anticipotBoleteria: r.anticipotBoleteria,
      creditoCombustible: r.creditoCombustible,
      observaciones: r.observaciones,
      vueltas: [r.vuelta_1, r.vuelta_2, r.vuelta_3, r.vuelta_4, r.sanMateo],
      gastos: {
        sello: r.sello,
        despachador: r.despachador,
        hoja: r.hoja,
        agua: r.agua,
        almuerzo: r.almuerzo,
        guardia: r.guardia,
        sello_portoviejo: r.sello_portoviejo,
        fenacotip: r.fenacotip,
        diesel_1: r.diesel_1,
        diesel_2: r.diesel_2,
        diesel_3: r.diesel_3,
        chofer: r.gasto_chofer,
        otros: r.otros
      },
      ingresos_totales: r.total_ingresos,
      gastos_totales: r.total_gastos,
      balance: r.balance  
    }));

    res.json(reportesFormateados);

  } catch (err) {
    console.error('Error al obtener reportes:', err);
    res.status(500).json({ error: 'Error al obtener reportes' });
  } finally {
    conn.release();
  }
});


app.post('/turnos', async (req, res) => {
  const { hora_salida, hora_llegada, id_cooperativa } = req.body;

  if (!hora_salida || !hora_llegada || !id_cooperativa) {
    return res.status(400).json({ error: 'Datos incompletos' });
  }

  const conn = await pool.getConnection();
  try {
    const [result] = await conn.query(
      'INSERT INTO turno (hora_salida, hora_llegada, id_cooperativa) VALUES (?, ?, ?)',
      [hora_salida, hora_llegada, id_cooperativa]
    );
    res.status(201).json({ id: result.insertId, hora_salida, hora_llegada, id_cooperativa });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Error al crear turno' });
  } finally {
    conn.release();
  }
});


app.get('/turnos', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT id_turno, hora_salida, hora_llegada
      FROM turno
    `);
    res.json(rows);
  } catch (err) {
    console.error('Error al obtener turnos:', err);
    res.status(500).json({ error: 'Error al obtener turnos' });
  }
});

app.get('/cooperativas', async (req, res) => {
  const [rows] = await pool.query('SELECT * FROM cooperativas');
  res.json(rows);
});


app.post("/reporte", async (req, res) => {
  const {
    id_turno,
    id_vehiculo,
    id_chofer,
    id_oficial,
    id_cooperativa,
    fecha,
    anticipotBoleteria,
    creditoCombustible,
    observaciones,
    vueltas, 
    gastos, 
  } = req.body;

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    const [rubroResult] = await conn.query(
      `INSERT INTO rubro (fecha, anticipotBoleteria, creditoCombustible, observaciones, id_turno)
       VALUES (?, ?, ?, ?, ?)`,
      [fecha, anticipotBoleteria, creditoCombustible, observaciones, id_turno]
    );
    const id_rubro = rubroResult.insertId;

    const [ingresoResult] = await conn.query(
      `INSERT INTO ingresos (id_rubro, vuelta_1, vuelta_2, vuelta_3, vuelta_4, sanMateo)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id_rubro, vueltas[0], vueltas[1], vueltas[2], vueltas[3], vueltas[4]]
    );

    const [gastoResult] = await conn.query(
      `INSERT INTO gastos (sello, despachador, hoja, agua, almuerzo, guardia,
         sello_portoviejo, fenacotip, diesel_1, diesel_2, diesel_3, chofer, otros, id_rubro)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        gastos.sello, gastos.despachador, gastos.hoja, gastos.agua, gastos.almuerzo,
        gastos.guardia, gastos.sello_portoviejo, gastos.fenacotip,
        gastos.diesel_1, gastos.diesel_2, gastos.diesel_3,
        gastos.chofer, gastos.otros, id_rubro
      ]
    );

    await conn.query(
      `INSERT INTO asignaciones (id_turno, id_vehiculo, id_chofer, id_oficial, id_cooperativa)
       VALUES (?, ?, ?, ?, ?)`,
      [id_turno, id_vehiculo, id_chofer, id_oficial, id_cooperativa]
    );

    await conn.commit();
    res.status(201).json({ message: "Reporte guardado correctamente", id_rubro });
  } catch (err) {
    await conn.rollback();
    console.error("Error al guardar reporte:", err);
    res.status(500).json({ error: "Error al guardar reporte" });
  } finally {
    conn.release();
  }
});

app.get('/ciudades', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id_ciudad, nombre FROM ciudad ORDER BY nombre');
    res.json(rows);
  } catch (err) {
    console.error('Error al obtener ciudades:', err);
    res.status(500).json({ error: 'Error al obtener ciudades' });
  }
});

app.get('/tipos-boleto', async (req, res) => {
  try {
    const [rows] = await pool.query('SELECT id_tipo_boleto, precio FROM tipoBoleto ORDER BY id_tipo_boleto');
    res.json(rows);
  } catch (err) {
    console.error('Error al obtener tipos de boleto:', err);
    res.status(500).json({ error: 'Error al obtener tipos de boleto' });
  }
});

app.get('/semana', (req, res) => {
  try {
    const { fecha } = req.query; // 'YYYY-MM-DD'
    if (!fecha) return res.status(400).json({ error: 'Parámetro fecha requerido' });

    const base = new Date(fecha + 'T00:00:00'); // evitar timezone issues
    const day = base.getUTCDay(); // 0 = dom, 1 = lun, ..., 6 = sab
    const diffToMonday = (day === 0) ? -6 : 1 - day; // retroceder hasta lunes

    const monday = new Date(base);
    monday.setUTCDate(base.getUTCDate() + diffToMonday);

    const semana = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday);
      d.setUTCDate(monday.getUTCDate() + i);
      const yyyy = d.getUTCFullYear();
      const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
      const dd = String(d.getUTCDate()).padStart(2, '0');
      semana.push({ fecha: `${yyyy}-${mm}-${dd}`, diaIdx: i });
    }

    res.json(semana);
  } catch (err) {
    console.error('Error al calcular semana:', err);
    res.status(500).json({ error: 'Error al calcular semana' });
  }
});


app.get('/boletos/semana/:id_vehiculo/:id_ciudad', async (req, res) => {
  const { id_vehiculo, id_ciudad } = req.params;
  const fechaQuery = req.query.fecha; // ej: 2025-10-13

  if (!fechaQuery) {
    return res.status(400).json({ error: 'Parámetro fecha requerido' });
  }

  // Calcular lunes de la semana
  const base = new Date(fechaQuery + 'T00:00:00');
  if (isNaN(base.getTime())) {
    return res.status(400).json({ error: 'Fecha inválida' });
  }

  const day = base.getUTCDay();
  const diffToMonday = (day === 0) ? -6 : 1 - day;
  const monday = new Date(base);
  monday.setUTCDate(base.getUTCDate() + diffToMonday);

  // Generar fechas lunes -> domingo
  const semana = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(monday);
    d.setUTCDate(monday.getUTCDate() + i);
    semana.push(d.toISOString().slice(0, 10));
  }

  try {
    const [rows] = await pool.query(
      `SELECT 
          b.id_boleto,
          b.id_tipo_boleto,
          b.id_vehiculo,
          b.id_ciudad,
          b.fecha,
          b.cantidad,
          tbc.precio,
          (b.cantidad * tbc.precio) AS valor_total
       FROM boletos b
       JOIN tipoBoletoCiudad tbc 
         ON b.id_ciudad = tbc.id_ciudad 
         AND b.id_tipo_boleto = tbc.id_tipo_boleto
       WHERE b.id_vehiculo = ? 
         AND b.id_ciudad = ?
         AND b.fecha IN (?)
       ORDER BY b.fecha ASC`,
      [id_vehiculo, id_ciudad, semana]
    );

    // Calcular totales diarios y total general
    const totalesDiarios = {};
    let totalGeneral = 0;

    for (const r of rows) {
      const dia = r.fecha.toISOString().slice(0, 10);
      totalesDiarios[dia] = (totalesDiarios[dia] || 0) + Number(r.valor_total);
      totalGeneral += Number(r.valor_total);
    }

    res.json({
      boletos: rows,
      totalesDiarios,
      totalGeneral
    });
  } catch (err) {
    console.error('Error al traer boletos de la semana:', err);
    res.status(500).json({ 
      error: 'Error al traer boletos de la semana',
      detalles: err.message 
    });
  }
});




app.post('/boletos/semana', async (req, res) => {
  const { id_vehiculo, id_ciudad, boletos, dias } = req.body;

  if (!id_vehiculo || !id_ciudad || !Array.isArray(boletos) || !Array.isArray(dias) || dias.length !== 7) {
    return res.status(400).json({ error: 'Payload inválido' });
  }

  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();

    for (const fila of boletos) {
      const { id_tipo_boleto, cantidades } = fila;

      if (!Array.isArray(cantidades) || cantidades.length !== 7) {
        throw new Error('Cantidades inválidas para un tipo de boleto');
      }

      for (let i = 0; i < 7; i++) {
        const fechaStr = dias[i];

        await conn.query(
          `INSERT INTO boletos (id_vehiculo, id_ciudad, id_tipo_boleto, fecha, cantidad)
           VALUES (?, ?, ?, ?, ?)
           ON DUPLICATE KEY UPDATE cantidad = ?`,
          [id_vehiculo, id_ciudad, id_tipo_boleto, fechaStr, cantidades[i], cantidades[i]]
        );
      }
    }

    await conn.commit();
    res.status(201).json({ message: 'Boletos guardados correctamente' });
  } catch (err) {
    await conn.rollback();
    console.error('Error al guardar boletos:', err);
    res.status(500).json({ error: 'Error al guardar boletos' });
  } finally {
    conn.release();
  }
});





app.get('/tipos-boleto-ciudad/:id_ciudad', async (req, res) => {
  try {
    const { id_ciudad } = req.params;
    const [rows] = await pool.query(
      `SELECT tbc.id_tipo_boleto, tbc.precio
       FROM tipoBoletoCiudad tbc
       WHERE tbc.id_ciudad = ?`,
      [id_ciudad]
    );
    res.json(rows);
  } catch (err) {
    console.error('Error al obtener tipos de boleto por ciudad:', err);
    res.status(500).json({ error: 'Error al obtener tipos de boleto por ciudad' });
  }
});


app.post('/choferes', async (req, res) => {
  const { nombre, telefono, id_cooperativa } = req.body;
  const conn = await pool.getConnection();
  try {
    const result = await conn.query(
      "INSERT INTO choferes (nombre, telefono, id_cooperativa) VALUES (?, ?, ?)",
      [nombre, telefono, id_cooperativa]
    );
    res.json({ id: result[0].insertId, nombre, telefono, id_cooperativa });
  } catch (err) {
    console.error("Error al crear chofer:", err);
    res.status(500).json({ error: "Error al crear chofer" });
  } finally {
    conn.release();
  }
});

app.post('/oficiales', async (req, res) => {
  const { nombre, telefono, id_cooperativa } = req.body;
  const conn = await pool.getConnection();
  try {
    const result = await conn.query(
      "INSERT INTO oficiales (nombre, telefono, id_cooperativa) VALUES (?, ?, ?)",
      [nombre, telefono, id_cooperativa]
    );
    res.json({ id: result[0].insertId, nombre, telefono, id_cooperativa });
  } catch (err) {
    console.error("Error al crear oficial:", err);
    res.status(500).json({ error: "Error al crear oficial" });
  } finally {
    conn.release();
  }
});

app.get("/choferes/:id_cooperativa", async (req, res) => {
  try {
    const { id_cooperativa } = req.params;
    const [rows] = await pool.query(
      "SELECT id, nombre FROM choferes WHERE id_cooperativa = ?",
      [id_cooperativa]
    );
    res.json(rows);
  } catch (err) {
    console.error("Error al obtener choferes:", err.message);
    res.status(500).json({ error: "Error en el servidor" });
  }
});


app.get("/oficiales/:id_cooperativa", async (req, res) => {
  try {
    const { id_cooperativa } = req.params;
    const [rows] = await pool.query(
      "SELECT id, nombre FROM oficiales WHERE id_cooperativa = ?",
      [id_cooperativa]
    );
    res.json(rows);
  } catch (err) {
    console.error("Error al obtener oficiales:", err.message);
    res.status(500).json({ error: "Error en el servidor" });
  }
});


app.post('/vehiculos', async (req, res) => {
  const { matricula, modelo, nombre, id_cooperativa } = req.body;
  const conn = await pool.getConnection();

  try {
    const result = await conn.query(
      "INSERT INTO vehiculo (matricula, modelo, nombre, id_cooperativa) VALUES (?, ?, ?, ?)",
      [matricula, modelo, nombre, id_cooperativa]
    );

    res.json({
      id: result[0].insertId,
      matricula,
      modelo,
      nombre,
      id_cooperativa
    });

  } catch (err) {
    console.error("Error al crear vehículo:", err);
    res.status(500).json({ error: "Error al crear vehículo" });
  } finally {
    conn.release();
  }
});


app.get('/vehiculos', async (req, res) => {
  const conn = await pool.getConnection();
  try {
    const [rows] = await conn.query(`
      SELECT v.id_vehiculo, v.matricula, v.modelo, v.nombre, c.nombre AS cooperativa
      FROM vehiculo v
      LEFT JOIN cooperativas c ON v.id_cooperativa = c.id
      ORDER BY v.id_vehiculo DESC
    `);
    res.json(rows);
  } catch (err) {
    console.error("Error al obtener vehículos:", err);
    res.status(500).json({ error: "Error al obtener vehículos" });
  } finally {
    conn.release();
  }
});


app.put('/vehiculos/:id', async (req, res) => {
  const { id } = req.params;
  const { matricula, modelo, nombre, id_cooperativa } = req.body;
  const conn = await pool.getConnection();

  try {
    const [result] = await conn.query(
      "UPDATE vehiculo SET matricula = ?, modelo = ?, nombre = ?, id_cooperativa = ? WHERE id_vehiculo = ?",
      [matricula, modelo, nombre, id_cooperativa, id]
    );

    if (result.affectedRows === 0) {
      res.status(404).json({ error: "Vehículo no encontrado" });
    } else {
      res.json({ message: "Vehículo actualizado correctamente" });
    }

  } catch (err) {
    console.error("Error al actualizar vehículo:", err);
    res.status(500).json({ error: "Error al actualizar vehículo" });
  } finally {
    conn.release();
  }
});


app.delete('/vehiculos/:id', async (req, res) => {
  const { id } = req.params;
  const conn = await pool.getConnection();

  try {
    const [result] = await conn.query("DELETE FROM vehiculo WHERE id_vehiculo = ?", [id]);

    if (result.affectedRows === 0) {
      res.status(404).json({ error: "Vehículo no encontrado" });
    } else {
      res.json({ message: "Vehículo eliminado correctamente" });
    }

  } catch (err) {
    console.error("Error al eliminar vehículo:", err);
    res.status(500).json({ error: "Error al eliminar vehículo" });
  } finally {
    conn.release();
  }
});

const PORT = process.env.PORT || 3000;

app.listen(PORT, () => {
  console.log("Servidor escuchando en el puerto " + PORT);
});


