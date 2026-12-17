const { sql, connectDB } = require("../config/db");


function convertstatusClaim(staus) {
    switch (staus) {
        case '5':
            return 'Pending'
            break;
        case '6':
            return 'Approved'
            break;
        case '7':
            return 'Rejected'
            break;
        case '8':
            return 'Processing'
            break;
        case '9':
            return 'Shipping'
            break;
        case '10':
            return 'Delivered'
            break;
        default:
            break;
    }
}

exports.Delivery = async (req, res) => {
    try {
        const pool = await connectDB();
        const result = await pool.request()
            .query(`
                SELECT delivery_id
                      ,claim_id
                      ,driver_id
                      ,delivery_status
                      ,receive_date
                      ,created_at
                FROM Delivery
                ORDER BY created_at DESC
            `);

        res.json({
            status: true,
            data: result.recordset
        });
    } catch (error) {
        res.status(500).json({
            status: false,
            message: error.message
        });
    }
};

exports.DeliveryDriver = async (req, res) => {
    try {
        const {
            driver_id,
            receive_date,
        } = req.body;
        const deliverv_status = "8";
        const pool = await connectDB();
        const result = await pool.request()
            .input("driver_id", sql.NVarChar(20), driver_id)
            .input("receive_date", sql.Date, receive_date)
            .input("delivery_status", sql.NVarChar(1), deliverv_status)
            .query(`
                           SELECT D.delivery_id,
				D.claim_id,
				D.delivery_status,
				D.driver_id,
				D.receive_date,
				D.truck_plate,
				c.claim_no,
				c.shipment
                FROM Delivery D
				left join claims c on c.claim_id=D.claim_id
                Where D.driver_id=@driver_id and DATE(D.receive_date)=@receive_date 
                and D.delivery_status=@delivery_status
                    AND NOT EXISTS (
        SELECT 1
        FROM Delivery D2
        WHERE D2.claim_id = D.claim_id
          AND D2.delivery_status = 9
    )
                ORDER BY D.created_at DESC
            `);

        res.json({
            status: true,
            data: result.recordset
        });
    } catch (error) {
        res.status(500).json({
            status: false,
            message: error.message
        });
    }
};


exports.createDelivery = async (req, res) => {
    let uploadedFile = null;

    try {
        const {
            claim_id,
            driver_id,
            delivery_status,
            truck_plate
        } = req.body;
        console.log('createDelivery req body', req.body);
        // รับชื่อไฟล์จาก multer
        uploadedFile = req.file ? req.file.filename : null;
        const statusClaim = convertstatusClaim(delivery_status);
        const pool = await connectDB();

        const deliveryResult = await pool.request()
            .input("claim_id", sql.Int, claim_id)
            .input(
                "driver_id",
                sql.VarChar,
                driver_id ? String(driver_id) : null
            )
            .input("delivery_status", sql.VarChar, delivery_status)
            .input("truck_plate", sql.NVarChar(10), truck_plate)
            .input("img_parth", sql.NVarChar(255), uploadedFile)
            .query(`
                INSERT INTO Delivery
                (
                    claim_id,
                    driver_id,
                    delivery_status,
                    receive_date,
                    truck_plate,
                    img_parth
                )
                VALUES
                (
                    @claim_id,
                    @driver_id,
                    @delivery_status,
                    NOW(),
                    @truck_plate,
                    @img_parth
                );

                SELECT LAST_INSERT_ID() AS delivery_id;
            `);

        // มอบหมาย พขร. (8) ไม่เปลี่ยนสถานะเคลม — เคลมอยู่ใน Processing / Rejected อยู่แล้ว
        // (เดิมตั้งเป็น Processing เสมอ ทำให้เคลมที่ไม่อนุมัติกลายเป็น Processing ชั่วขณะ)
        // และไม่ตั้งสถานะเมื่อเป็นค่าที่ไม่รู้จัก (เดิมจะกลายเป็นค่าว่าง)
        if (statusClaim && String(delivery_status) !== "8") {
            const sqlupdataClaim = `
      UPDATE claims
      SET current_status=@status
      WHERE claim_id = @claim_id
    `;
            await pool.request()
                .input('claim_id', sql.Int, Number(claim_id))
                .input('status', sql.NVarChar(50), statusClaim)
                .query(sqlupdataClaim);
        }

        res.json({
            status: true,
            message: "Insert Delivery Success",
            delivery_id: deliveryResult.recordset[0].delivery_id,
            img_parth: uploadedFile
        });

    } catch (error) {
        res.status(500).json({
            status: false,
            message: error.message
        });
    }
};


exports.UpdataDelivery = async (req, res) => {
    try {
        const { delivery_id, claim_id, driver_id, delivery_status } = req.body;
        const pool = await connectDB();
        const result = await pool.request()
            .input("delivery_id", sql.Int, delivery_id)
            .input("claim_id", sql.Int, claim_id)
            .input("driver_id", sql.VarChar, driver_id ? String(driver_id) : null)
            .input("delivery_status", sql.VarChar, delivery_status)
            .query(`
                UPDATE Delivery
                SET 
                    claim_id = @claim_id,
                    driver_id = @driver_id,
                    delivery_status = @delivery_status,
                    receive_date = NOW()
                WHERE
                    delivery_id=@delivery_id
            `);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({
                status: false,
                message: "Delivery not found"
            });
        }
        res.json({
            status: true,
            message: "Updata Success"
        });
    } catch (error) {
        res.status(500).json({
            status: false,
            message: error.message
        });
    }
};

exports.DelDelivery = async (req, res) => {
    try {
        const { delivery_id } = req.body;
        const pool = await connectDB();
        const result = await pool.request()
            .input("delivery_id", sql.Int, delivery_id)
            .query(`
                DELETE FROM Delivery
                WHERE delivery_id=@delivery_id
            `);

        if (result.rowsAffected[0] === 0) {
            return res.status(404).json({
                status: false,
                message: "Delivery not found"
            });
        }

        res.json({
            status: true,
            message: "Delete Success"
        });
    } catch (error) {
        res.status(500).json({
            status: false,
            message: error.message
        });
    }
};