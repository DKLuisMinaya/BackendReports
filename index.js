import express from "express";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import dotenv from "dotenv";
import { pool } from "./db.js";
import cors from "cors";

dotenv.config();



const app = express();
app.use(express.json());

app.use(cors());

const TOKEN_KEY = process.env.TOKEN_KEY;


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
       FROM Vehiculo
       WHERE id_cooperativa = ?`,
      [cooperativaId]
    );
    res.json(vehiculos);
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: "Error al listar vehículos" });
  }
});


app.get('/reportes/:vehiculoId/:fecha', async (req, res) => {
  const { vehiculoId } = req.params;

  const conn = await pool.getConnection();
  try {
    const [reportes] = await conn.query(
      `SELECT 
          r.id_rubro,
          r.fecha,
          r.anticipotBoleteria,
          r.creditoCombustible,
          r.observaciones,
          t.hora_salida,
          t.hora_llegada,
          a.id_chofer,
          c.nombre AS chofer,
          a.id_oficial,
          o.nombre AS oficial,
          i.vuelta_1, i.vuelta_2, i.vuelta_3, i.vuelta_4, i.sanMateo,
          g.sello, g.despachador, g.hoja, g.agua, g.almuerzo, g.guardia,
          g.sello_portoviejo, g.fenacotip, g.diesel_1, g.diesel_2, g.diesel_3, g.chofer AS gasto_chofer, g.otros,
          (COALESCE(i.vuelta_1,0) + COALESCE(i.vuelta_2,0) + COALESCE(i.vuelta_3,0) + 
     COALESCE(i.vuelta_4,0) + COALESCE(i.sanMateo,0)) AS total_ingresos,

    (COALESCE(g.sello,0) + COALESCE(g.despachador,0) + COALESCE(g.hoja,0) + 
     COALESCE(g.agua,0) + COALESCE(g.almuerzo,0) + COALESCE(g.guardia,0) + 
     COALESCE(g.sello_portoviejo,0) + COALESCE(g.fenacotip,0) + 
     COALESCE(g.diesel_1,0) + COALESCE(g.diesel_2,0) + COALESCE(g.diesel_3,0) + 
     COALESCE(g.chofer,0) + COALESCE(g.otros,0)) AS total_gastos
        FROM Rubro r
        INNER JOIN Asignaciones a ON a.id_turno = r.id_turno
        LEFT JOIN Turno t ON t.id_turno = r.id_turno
        LEFT JOIN Ingresos i ON i.id_rubro = r.id_rubro
        LEFT JOIN Gastos g ON g.id_rubro = r.id_rubro
        LEFT JOIN Choferes c ON c.id = a.id_chofer
        LEFT JOIN Oficiales o ON o.id = a.id_oficial
        WHERE a.id_vehiculo = ?`,
      [vehiculoId]
    );

    const reportesFormateados = reportes.map(r => ({
      id_rubro: r.id_rubro,
      fecha: r.fecha,
      turno: { hora_salida: r.hora_salida, hora_llegada: r.hora_llegada },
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
    }));

    res.json(reportesFormateados);
  } catch (err) {
    console.error('Error al obtener reportes:', err);
    res.status(500).json({ error: 'Error al obtener reportes' });
  } finally {
    conn.release();
  }
});


app.get('/turnos', async (req, res) => {
  try {
    const [rows] = await pool.query(`
      SELECT id_turno, hora_salida, hora_llegada
      FROM Turno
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
      `INSERT INTO Rubro (fecha, anticipotBoleteria, creditoCombustible, observaciones, id_turno)
       VALUES (?, ?, ?, ?, ?)`,
      [fecha, anticipotBoleteria, creditoCombustible, observaciones, id_turno]
    );
    const id_rubro = rubroResult.insertId;

    const [ingresoResult] = await conn.query(
      `INSERT INTO Ingresos (id_rubro, vuelta_1, vuelta_2, vuelta_3, vuelta_4, sanMateo)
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
      `INSERT INTO Asignaciones (id_turno, id_vehiculo, id_chofer, id_oficial, id_cooperativa)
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


app.listen(3000, () => {
  console.log("Servidor corriendo en http://localhost:3000");
});

