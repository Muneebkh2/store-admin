import { Route, Routes } from 'react-router-dom';
import { CreateOrder } from './CreateOrder';
import { EditOrder } from './EditOrder';
import { OrderList } from './OrderList';
import { OrderPage } from './OrderPage';
import { PrintOrders } from './PrintOrders';
import './orders.css';

export default function Orders() {
	return (
		<Routes>
			<Route index element={ <OrderList /> } />
			<Route path="new" element={ <CreateOrder /> } />
			<Route path="print" element={ <PrintOrders /> } />
			<Route path=":id" element={ <OrderPage /> } />
			<Route path=":id/edit" element={ <EditOrder /> } />
			<Route path=":id/print" element={ <PrintOrders /> } />
		</Routes>
	);
}
