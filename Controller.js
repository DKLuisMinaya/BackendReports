const express = require("express");
const jwt = require("jsonwebtoken");
const bcrypt = require("bcryptjs");
const mysql = require("mysql2/promise");
const cors = require("cors");

const app = express();
app.use(express.json());
app.use(cors());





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



const auth = (roles = []) => {
  return (req, res, next) => {
    const header = req.headers["authorization"];
    if (!header) return res.status(401).json({ error: "Token requerido" });

    const token = header.split(" ")[1];
    jwt.verify(token, "secreto_jwt", (err, decoded) => {
      if (err) return res.status(403).json({ error: "Token inválido" });
      if (roles.length && !roles.includes(decoded.rol)) {
        return res.status(403).json({ error: "Acceso denegado" });
      }
      req.user = decoded;
      next();
    });
  };
};



app.listen(3000, () => console.log("Servidor corriendo en http://localhost:3000"));
